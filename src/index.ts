// Personal Web AI — Cloudflare Worker backend (Workers AI)
// Self-contained: no ./types import needed. Bindings required: AI (Workers AI) and ASSETS (static files).

interface Env {
  AI: any;
  ASSETS: { fetch(request: Request): Promise<Response> };
}
type Msg = { role: "system" | "user" | "assistant"; content: string | unknown[] };

const MODELS = [
  { id: "@cf/meta/llama-3.1-8b-instruct-fast", name: "Lightning", tag: "Fastest" },
  { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", name: "Genius 70B", tag: "Smartest" },
  { id: "@cf/google/gemma-4-26b-a4b-it", name: "Gemma 4", tag: "Balanced" },
  { id: "@cf/qwen/qwen2.5-coder-32b-instruct", name: "Coder 32B", tag: "Code" },
];
const FAST = MODELS[0].id;
const SMART = MODELS[1].id;
const VISION = "@cf/google/gemma-4-26b-a4b-it";
const WHISPER = "@cf/openai/whisper-large-v3-turbo";
const TTS = "@cf/myshell-ai/melotts";
const KLEIN4 = "@cf/black-forest-labs/flux-2-klein-4b";
const KLEIN9 = "@cf/black-forest-labs/flux-2-klein-9b";
const SCHNELL = "@cf/black-forest-labs/flux-1-schnell";
const LUCID = "@cf/leonardo/lucid-origin";

const SYSTEM =
  "You are Web AI, the assistant of the Personal Web AI project: a capable, friendly, accurate general-purpose AI. " +
  "Help with writing, coding, learning, analysis, brainstorming and everyday questions. Explain step by step when useful, without filler. " +
  "Use Markdown (headings, lists, tables, fenced code blocks) when it improves readability. " +
  "Never invent citations, sources, files or capabilities. You can create images and videos through the app's Studio (tell users to use the + menu, or type /image or /video). " +
  "You can also create downloadable files (PDF, Word, Excel, PowerPoint, CSV, HTML, code, text and more): users just ask, e.g. 'create a PDF about...' or type /file, or use + > Create file. " +
  "If asked who you are, say you are Web AI. Address the user by the exact name supplied by the app.";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const run = (env: Env, model: string, input: unknown): Promise<any> => env.AI.run(model, input);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (pathname === "/api/health" || pathname === "/api/models")
      return json({ ok: true, models: MODELS, default: FAST });
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    switch (pathname) {
      case "/api/chat": return chat(request, env);
      case "/api/generate-image": return generateImage(request, env);
      case "/api/edit-image": return editImage(request, env);
      case "/api/create-file": return createFile(request, env);
      case "/api/plan": return planVideo(request, env);
      case "/api/tts": return speak(request, env);
      case "/api/images":
      case "/api/video": return vision(request, env);
      case "/api/file": return fileToText(request, env);
      case "/api/audio": return transcribe(request, env);
      default: return json({ error: "Not found" }, 404);
    }
  },
};

/* ---------- helpers ---------- */
function toB64(data: unknown): string {
  if (typeof data === "string") return data;
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : (data as Uint8Array);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function extractText(r: unknown): string {
  if (typeof r === "string") return r;
  const o = (r ?? {}) as any;
  return (
    (typeof o.response === "string" && o.response) ||
    (typeof o.text === "string" && o.text) ||
    (typeof o.output_text === "string" && o.output_text) ||
    o.choices?.[0]?.message?.content ||
    o.choices?.[0]?.text ||
    ""
  );
}

// Turns Workers AI server-sent events (legacy or OpenAI style) into simple `data: {"t":"..."}` events.
function normalize(up: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const dec = new TextDecoder(), enc = new TextEncoder();
  let buf = "";
  return up.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          const s = line.trim();
          if (!s.startsWith("data:")) continue;
          const d = s.slice(5).trim();
          if (!d || d === "[DONE]") continue;
          try {
            const j = JSON.parse(d);
            const t = typeof j.response === "string" ? j.response : j.choices?.[0]?.delta?.content;
            if (t) ctl.enqueue(enc.encode(`data: ${JSON.stringify({ t })}\n\n`));
          } catch { /* ignore partial event */ }
        }
      },
      flush(ctl) { ctl.enqueue(enc.encode("data: [DONE]\n\n")); },
    }),
  );
}

/* ---------- chat (streaming) ---------- */
async function chat(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { messages?: Msg[]; playerName?: string; model?: string };
    const name = String(body.playerName || "friend").slice(0, 80);
    const history = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .slice(-24)
      .map((m) => ({ role: m.role, content: String(m.content ?? "").slice(0, 24000) }));
    if (!history.length) return json({ error: "Please send a message." }, 400);

    const messages = [
      { role: "system", content: `${SYSTEM} The user's name is exactly "${name}"; if asked who they are, answer "You are ${name}."` },
      ...history,
    ];
    const wanted = MODELS.some((m) => m.id === body.model) ? (body.model as string) : FAST;
    const order = wanted === FAST ? [FAST] : [wanted, FAST];

    let lastError: unknown;
    for (const model of order) {
      try {
        const res = await run(env, model, { messages, max_tokens: 4096, temperature: 0.7, stream: true });
        if (res instanceof ReadableStream)
          return new Response(normalize(res), {
            headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Model": model },
          });
        return json({ text: extractText(res), model });
      } catch (e) {
        lastError = e;
        console.error("chat model failed", model, errMsg(e));
      }
    }
    return json({ error: "Web AI could not answer right now: " + errMsg(lastError) }, 500);
  } catch (e) {
    return json({ error: "Web AI could not process your request." }, 500);
  }
}

/* ---------- image generation ---------- */
function klein(env: Env, model: string, prompt: string, w: number, h: number, input?: Blob): Promise<any> {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", String(w));
  form.append("height", String(h));
  if (input) form.append("input_image_0", input, "input.jpg");
  const r = new Response(form);
  return run(env, model, { multipart: { body: r.body, contentType: r.headers.get("content-type") } });
}

const isSafety = (m: string): boolean =>
  /3030|8007|flagged|nsfw|safety|unsafe|content policy/i.test(m);
const snap = (n: unknown, d: number): number => {
  const v = Math.round((Number(n) || d) / 16) * 16;
  return Math.min(1536, Math.max(512, v));
};

async function enhancePrompt(env: Env, idea: string): Promise<string | null> {
  try {
    const r = await run(env, FAST, {
      messages: [
        { role: "system", content: "Rewrite the user's idea as ONE vivid image-generation prompt (max 70 words): subject, setting, composition, lighting, mood, style, lens/detail. Keep the original intent. Output only the prompt, no quotes." },
        { role: "user", content: idea },
      ],
      max_tokens: 200,
      temperature: 0.7,
    });
    const t = extractText(r).trim().replace(/^["']|["']$/g, "");
    return t ? t.slice(0, 1500) : null;
  } catch { return null; }
}

async function safeRewrite(env: Env, idea: string): Promise<string | null> {
  try {
    const r = await run(env, FAST, {
      messages: [
        { role: "system", content: "Rewrite the image request as one concise, safe prompt for a general image generator. Keep harmless creative intent. Remove explicit sexual content, minors in sexual contexts, graphic gore and wrongdoing. If it cannot be made safe, return exactly SAFE_REJECT. Output only the prompt." },
        { role: "user", content: idea },
      ],
      max_tokens: 200,
      temperature: 0.2,
    });
    const t = extractText(r).trim();
    return !t || t === "SAFE_REJECT" ? null : t.slice(0, 1500);
  } catch { return null; }
}

function pickImage(result: any): string | null {
  const img = result && typeof result === "object" ? result.image : null;
  if (!img) return null;
  if (typeof img === "string") return img.startsWith("data:") || img.startsWith("http") ? img : `data:image/jpeg;base64,${img}`;
  return `data:image/jpeg;base64,${toB64(img)}`;
}

async function generateImage(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { prompt?: string; width?: number; height?: number; enhance?: boolean };
    const idea = String(body.prompt || "").trim();
    if (!idea) return json({ error: "Please enter an image prompt." }, 400);
    if (idea.length > 2048) return json({ error: "Prompt is too long (max 2048 characters)." }, 400);
    const w = snap(body.width, 1024), h = snap(body.height, 1024);

    let prompt = idea;
    let adjusted = false;
    if (body.enhance) {
      const better = await enhancePrompt(env, idea);
      if (better) { prompt = better; adjusted = true; }
    }

    const chain = (p: string) => [
      () => klein(env, KLEIN4, p, w, h),
      () => klein(env, KLEIN4, p, 1024, 1024),
      () => klein(env, KLEIN9, p, w, h),
      () => run(env, SCHNELL, { prompt: p, steps: 4 }),
      () => run(env, LUCID, { prompt: p, width: w, height: h, guidance: 4.5, num_steps: 24 }),
    ];
    const attempt = async (p: string): Promise<{ img: string | null; safety: boolean; errors: string[] }> => {
      const errors: string[] = [];
      for (const step of chain(p)) {
        try {
          const img = pickImage(await step());
          if (img) return { img, safety: false, errors };
        } catch (e) {
          const m = errMsg(e);
          errors.push(m);
          if (isSafety(m)) return { img: null, safety: true, errors };
        }
      }
      return { img: null, safety: false, errors };
    };

    let out = await attempt(prompt);
    if (!out.img && out.safety) {
      const safe = await safeRewrite(env, idea);
      if (safe) { prompt = safe; adjusted = true; out = await attempt(prompt); }
    }
    if (out.img) return json({ success: true, image: out.img, promptUsed: prompt, promptAdjusted: adjusted });
    if (out.safety)
      return json({ error: "This image request could not be safely generated. Try a different description.", code: "IMAGE_PROMPT_REJECTED" }, 400);
    console.error("image generation failed", out.errors);
    return json({ error: "Image generation failed. " + (out.errors[0] || "No model returned an image.") }, 500);
  } catch (e) {
    return json({ error: "Could not generate the image: " + errMsg(e) }, 500);
  }
}

async function editImage(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { image?: string; prompt?: string };
    const image = String(body.image || "");
    const prompt = String(body.prompt || "").trim();
    if (!image.startsWith("data:image/")) return json({ error: "Please upload an image to modify." }, 400);
    if (!prompt || prompt.length > 1000) return json({ error: "Describe the change (max 1000 characters)." }, 400);
    const bytes = Uint8Array.from(atob(image.slice(image.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    const edit = `Edit the uploaded image. ${prompt}. Keep the subject, composition, lighting and everything not mentioned unchanged.`;
    const out = pickImage(await klein(env, KLEIN4, edit, 1024, 1024, new Blob([bytes], { type: "image/jpeg" })));
    return out ? json({ success: true, image: out }) : json({ error: "The editing model returned no image." }, 500);
  } catch (e) {
    return json({ error: "Could not edit this image: " + errMsg(e) }, 500);
  }
}


/* ---------- file generation: any file type from a prompt ---------- */
const CODER = "@cf/qwen/qwen2.5-coder-32b-instruct";
const FILE_ALIAS: Record<string, string> = { doc: "docx", xls: "xlsx", ppt: "pptx", htm: "html", markdown: "md", text: "txt", python: "py", javascript: "js", typescript: "ts" };
const CODE_EXT = new Set(["py", "js", "ts", "jsx", "tsx", "java", "c", "cpp", "cs", "go", "rs", "php", "rb", "kt", "swift", "sh", "sql", "html", "css"]);
const BLOCKED_EXT = /^(exe|dll|msi|apk|app|scr|com|bin|iso|dmg|jar|so|dylib|sys|zip|rar|7z|tar|gz|png|jpe?g|gif|webp|bmp|mp3|wav|mp4|mov|avi|mkv)$/i;
const BINARY_MSG = "That is a binary file type I cannot write as text. For pictures use /image, for videos use the Video Studio, or ask for PDF, Word, Excel, PowerPoint, CSV, text or code files.";

function fileSystem(hint: string, name: string): string {
  return (
    "You are the file generator of Web AI. You create complete, ready-to-use files. Reply in EXACTLY this layout and nothing else:\n" +
    "FILENAME: <short-name.ext>\n=====\n<the full file content>\n\n" +
    "Rules: no explanations, no markdown code fences around the content, no text before FILENAME or after the content. " +
    (hint ? `The extension MUST be .${hint}. ` : "Choose the most suitable extension for what the user asked. ") +
    "Content rules by type:\n" +
    "- pdf, docx: write the document in Markdown (# title, ## headings, paragraphs, - bullets, 1. numbered lists, **bold**, | tables |). Make it complete, well structured and professional.\n" +
    "- pptx: Markdown slides. First line '# Deck title', second line a subtitle. Then each slide starts with '## Slide title' followed by 3-6 short '- ' bullets, each under 15 words (or one | table | with the same number of cells in every row). Use 6-12 slides unless asked otherwise.\n" +
    "- xlsx: CSV rows (first row = headers). Use formulas such as =SUM(B2:B10) where useful. For several sheets put a line '=== Sheet name ===' before each sheet's rows.\n" +
    "- csv: plain CSV with a header row.\n" +
    "- html: one complete self-contained HTML5 file (inline CSS and JS) that works when opened.\n" +
    "- code and text files (py, js, java, json, txt, md, sql, etc.): the exact raw file content, complete and runnable.\n" +
    "Write in the language the user used. Never leave placeholders such as TODO or '...'. " +
    `The user's name is ${name}; use it only if the file needs an author or recipient.`
  );
}

function parseFile(raw: string, hint: string, idea: string): { filename: string; ext: string; content: string } {
  const t = raw.replace(/\r/g, "").trim();
  const m = t.match(/FILENAME:[ \t]*([^\n]+)/i);
  const name = m ? m[1].trim().replace(/^["'`]+|["'`]+$/g, "") : "";
  let content = m ? t.slice((m.index ?? 0) + m[0].length) : t;
  content = content.replace(/^\s*={3,}[ \t]*\n/, "").replace(/^\n+/, "");
  const fence = content.match(/^```[\w+#.\-]*[ \t]*\n([\s\S]*?)\n?```[ \t]*$/);
  if (fence) content = fence[1];
  content = content.trimEnd();
  let ext = (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || "").toLowerCase();
  ext = hint || ext || "txt";
  ext = FILE_ALIAS[ext] || ext;
  let base = name.replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 50);
  if (!base) base = idea.replace(/[^\w ]+/g, " ").trim().split(/\s+/).slice(0, 4).join("-").toLowerCase().slice(0, 40) || "web-ai-file";
  return { filename: `${base}.${ext}`, ext, content };
}

async function createFile(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { prompt?: string; ext?: string; playerName?: string; history?: Msg[] };
    const idea = String(body.prompt || "").trim().slice(0, 4000);
    if (!idea) return json({ error: "Tell me what file to create." }, 400);
    let hint = String(body.ext || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
    hint = FILE_ALIAS[hint] || hint;
    if (hint && BLOCKED_EXT.test(hint)) return json({ error: BINARY_MSG }, 400);
    const name = String(body.playerName || "friend").slice(0, 80);
    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .slice(-6)
      .map((m) => ({ role: m.role, content: String(m.content ?? "").slice(0, 6000) }));
    const messages = [
      { role: "system", content: fileSystem(hint, name) },
      ...history,
      { role: "user", content: `Create this file now: ${idea}\n(If this refers to earlier messages, use them as the source material.)` },
    ];
    const first = hint && CODE_EXT.has(hint) ? CODER : SMART;
    const order = [...new Set([first, SMART, FAST])];

    let lastError: unknown;
    for (const model of order) {
      try {
        const out = parseFile(extractText(await run(env, model, { messages, max_tokens: 4096, temperature: 0.4 })), hint, idea);
        if (BLOCKED_EXT.test(out.ext)) return json({ error: BINARY_MSG }, 400);
        if (out.content.trim().length < 2) throw new Error("The model returned an empty file.");
        return json({ success: true, filename: out.filename, ext: out.ext, content: out.content.slice(0, 120000), model });
      } catch (e) {
        lastError = e;
        console.error("file model failed", model, errMsg(e));
      }
    }
    return json({ error: "Could not create the file right now: " + errMsg(lastError) }, 500);
  } catch (e) {
    return json({ error: "Could not create the file: " + errMsg(e) }, 500);
  }
}

/* ---------- video: AI storyboard (script + image prompts + narration) ---------- */
async function planVideo(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { prompt?: string; duration?: number };
    const idea = String(body.prompt || "").trim().slice(0, 1500);
    if (!idea) return json({ error: "Please describe your video." }, 400);
    const total = Math.min(120, Math.max(10, Number(body.duration) || 30));
    const n = Math.min(10, Math.max(3, Math.round(total / 7)));

    const ask =
      `Create a ${total}-second video storyboard with exactly ${n} scenes about: "${idea}". ` +
      `Return ONLY valid JSON, no markdown: {"title":string,"scenes":[{"heading":string (max 6 words),"caption":string (max 18 words, on-screen text),` +
      `"narration":string (1-2 spoken sentences, about ${Math.round(total / n)} seconds when read),"imagePrompt":string (detailed, cinematic visual, no text in image),"accent":"#rrggbb"}]}. ` +
      `Be accurate and engaging; scenes must follow a clear story arc.`;

    for (const model of [SMART, FAST]) {
      try {
        const r = extractText(await run(env, model, {
          messages: [{ role: "system", content: "You are a film director and scriptwriter. Output strict JSON only." }, { role: "user", content: ask }],
          max_tokens: 3000,
          temperature: 0.6,
        }));
        const a = r.indexOf("{"), b = r.lastIndexOf("}");
        const plan = JSON.parse(r.slice(a, b + 1));
        const scenes = (Array.isArray(plan.scenes) ? plan.scenes : []).slice(0, n).map((s: any, i: number) => ({
          heading: String(s.heading || `Part ${i + 1}`).slice(0, 60),
          caption: String(s.caption || "").slice(0, 160),
          narration: String(s.narration || s.caption || "").slice(0, 400),
          imagePrompt: String(s.imagePrompt || `${idea}, scene ${i + 1}, cinematic`).slice(0, 600),
          accent: /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : "#22d3ee",
        }));
        if (scenes.length >= 2) return json({ success: true, title: String(plan.title || idea).slice(0, 70), scenes });
      } catch (e) {
        console.error("plan failed", model, errMsg(e));
      }
    }
    // Fallback so the studio always works.
    const arc = ["The Beginning", "The Rise", "The Challenge", "The Impact", "The Future"];
    const scenes = Array.from({ length: n }, (_, i) => ({
      heading: arc[i % arc.length],
      caption: `${idea} — chapter ${i + 1}`,
      narration: `${idea}. Chapter ${i + 1}: ${arc[i % arc.length]}.`,
      imagePrompt: `${idea}, ${arc[i % arc.length]}, cinematic lighting, highly detailed`,
      accent: ["#22d3ee", "#a78bfa", "#f472b6", "#fbbf24", "#4ade80"][i % 5],
    }));
    return json({ success: true, title: idea.slice(0, 70), scenes, fallback: true });
  } catch (e) {
    return json({ error: "Could not write the video script: " + errMsg(e) }, 500);
  }
}

async function speak(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { text?: string; lang?: string };
    const text = String(body.text || "").trim().slice(0, 600);
    if (!text) return json({ error: "No text to speak." }, 400);
    const r = await run(env, TTS, { prompt: text, lang: String(body.lang || "en").slice(0, 5) });
    const audio = typeof r === "string" ? r : r?.audio;
    return audio ? json({ success: true, audio: toB64(audio), mime: "audio/mpeg" }) : json({ error: "No audio returned." }, 500);
  } catch (e) {
    return json({ error: "Voice generation failed: " + errMsg(e) }, 500);
  }
}

/* ---------- understanding: images / video frames, documents, audio ---------- */
async function vision(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { images?: string[]; frames?: string[]; question?: string; playerName?: string; fileNames?: string[] };
    const list = (Array.isArray(body.images) ? body.images : Array.isArray(body.frames) ? body.frames : [])
      .filter((x): x is string => typeof x === "string" && x.startsWith("data:image/"))
      .slice(0, 8);
    if (!list.length) return json({ error: "No images were received." }, 400);
    const question = String(body.question || "Describe and analyze these images.").slice(0, 4000);
    const content: unknown[] = [
      { type: "text", text: `You are Web AI. The user's name is ${String(body.playerName || "friend").slice(0, 80)}. Analyze the images together (in the given order) and answer only from what is visible; say when something is unclear. Question: ${question}` },
      ...list.map((url) => ({ type: "image_url", image_url: { url } })),
    ];
    const r = await run(env, VISION, { messages: [{ role: "user", content }], max_tokens: 2048 });
    return json({ success: true, text: extractText(r) });
  } catch (e) {
    return json({ error: "Could not analyze the image(s). Try smaller images." }, 500);
  }
}

async function fileToText(request: Request, env: Env): Promise<Response> {
  try {
    const form = await request.formData();
    const files = form.getAll("file").filter((f): f is File => f instanceof File).slice(0, 20);
    if (!files.length) return json({ error: "No file was uploaded." }, 400);
    const out: { name: string; text: string }[] = [];
    for (const f of files) {
      let text = "";
      try {
        const r = await env.AI.toMarkdown(
          { name: f.name, blob: new Blob([await f.arrayBuffer()], { type: f.type || "application/octet-stream" }) },
          { conversionOptions: { output: { format: "text" }, pdf: { metadata: false } } },
        );
        const c = Array.isArray(r) ? r[0] : r;
        if (c && c.format !== "error") text = c.data || "";
      } catch (e) { console.error("file convert", f.name, errMsg(e)); }
      out.push({ name: f.name, text });
    }
    return json({ success: true, files: out });
  } catch (e) {
    return json({ error: "Could not read this file." }, 500);
  }
}

async function transcribe(request: Request, env: Env): Promise<Response> {
  try {
    const f = (await request.formData()).get("file");
    if (!(f instanceof File) || !f.size) return json({ error: "No audio file was uploaded." }, 400);
    if (f.size > 100 * 1024 * 1024) return json({ error: "Audio file is too large (max 100 MB)." }, 413);
    const r = (await run(env, WHISPER, { audio: toB64(new Uint8Array(await f.arrayBuffer())), task: "transcribe" })) as any;
    return json({ success: true, name: f.name, transcript: r?.text || "", vtt: r?.vtt || "" });
  } catch (e) {
    return json({ error: "Could not transcribe this audio." }, 500);
  }
}
