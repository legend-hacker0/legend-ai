// Legend AI — Cloudflare Worker backend (Workers AI)
// NOTE: the Video Studio and image generation now run in the browser with the user's Groq key (set via the gear icon).
// The /api/generate-image, /api/plan, /api/tts and /api/ai-video routes below are kept untouched and are simply not called by index.html right now.
// Self-contained: no ./types import needed. Bindings required: AI (Workers AI) and ASSETS (static files).

interface Env {
  AI: any;
  ASSETS: { fetch(request: Request): Promise<Response> };
  AI_GATEWAY?: string; // optional: AI Gateway name used for third-party video models (default "default")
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
const TTS_EN = "@cf/deepgram/aura-2-en"; // replaces MeloTTS, which Cloudflare retired on 2026-11-20
const TTS_ES = "@cf/deepgram/aura-2-es";
const TTS_FALLBACK = "@cf/deepgram/aura-1";
const KLEIN4 = "@cf/black-forest-labs/flux-2-klein-4b";
const KLEIN9 = "@cf/black-forest-labs/flux-2-klein-9b";
const SCHNELL = "@cf/black-forest-labs/flux-1-schnell";
const LUCID = "@cf/leonardo/lucid-origin";

const SYSTEM =
  "You are Legend AI, the assistant of the Legend AI project: a capable, friendly, accurate general-purpose AI. " +
  "Help with writing, coding, learning, analysis, brainstorming and everyday questions. Explain step by step when useful, without filler. " +
  "Use Markdown (headings, lists, tables, fenced code blocks) when it improves readability. " +
  "Never invent citations, sources, files or capabilities. You can create images and videos: users just ask in plain words, e.g. 'create an image of a car' or 'create a video about the moon lander'. " +
  "You can also create downloadable files (PDF, Word, Excel, PowerPoint, CSV, HTML, code, text and more): users just ask, e.g. 'create a PDF about...' or 'create a file of solar system ppt'. " +
  "You can also make GIFs, MP3/WAV audio (spoken voice or music) and PNG/JPG images as files, and edit uploaded files: convert between formats (PDF, Word, Excel, PowerPoint, images, audio, video), merge files, trim audio or video by time, change a document's background and fonts, or rewrite it shorter or longer into new files. " +
  "If asked who you are, say you are Legend AI. Address the user by the exact name supplied by the app.";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const run = (env: Env, model: string, input: unknown, opts?: unknown): Promise<any> =>
  opts ? env.AI.run(model, input, opts) : env.AI.run(model, input);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (pathname === "/api/health" || pathname === "/api/models")
      return json({ ok: true, models: MODELS, default: FAST, video: { fast: VIDEO_FAST, best: VIDEO_BEST } });
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    switch (pathname) {
      case "/api/chat": return chat(request, env);
      case "/api/generate-image": return generateImage(request, env);
      case "/api/edit-image": return editImage(request, env);
      case "/api/create-file": return createFile(request, env);
      case "/api/transform-file": return transformFile(request, env);
      case "/api/plan-media": return planMedia(request, env);
      case "/api/plan": return planVideo(request, env);
      case "/api/ai-video": return aiVideo(request, env);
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
const VOICE_SYS = " This is a live voice conversation: answer aloud in plain spoken sentences (no Markdown, lists or emojis), brief but fully correct. Be precise with facts, dates and numbers; work calculations out carefully and give only the result; if you are not sure, say so instead of guessing, and never invent facts.";
async function chat(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { messages?: Msg[]; playerName?: string; model?: string; voice?: boolean };
    const name = String(body.playerName || "friend").slice(0, 80);
    const history = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .slice(-24)
      .map((m) => ({ role: m.role, content: String(m.content ?? "").slice(0, 24000) }));
    if (!history.length) return json({ error: "Please send a message." }, 400);

    const messages = [
      { role: "system", content: `${SYSTEM} The user's name is exactly "${name}"; if asked who they are, answer "You are ${name}."${body.voice ? VOICE_SYS : ""}` },
      ...history,
    ];
    const wanted = MODELS.some((m) => m.id === body.model) ? (body.model as string) : FAST;
    const order = wanted === FAST ? [FAST] : [wanted, FAST];

    let lastError: unknown;
    for (const model of order) {
      try {
        const res = await run(env, model, { messages, max_tokens: body.voice ? 700 : 4096, temperature: body.voice ? 0.3 : 0.7, stream: true });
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
    return json({ error: "Legend AI could not answer right now: " + errMsg(lastError) }, 500);
  } catch (e) {
    return json({ error: "Legend AI could not process your request." }, 500);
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
// The free Workers AI plan has a daily allowance; once it is used up every model fails the same way.
const isQuota = (m: string): boolean =>
  /4006|daily free allocation|free allocation|neurons|quota/i.test(m);
// Busy / capacity / network style errors that are worth one quick retry.
const isTransient = (m: string): boolean =>
  /3040|capacity|temporar|overload|busy|try again|timeout|timed out|rate limit|unavailable|internal error|network|\b(429|500|502|503|504)\b/i.test(m);
const snap = (n: unknown, d: number): number => {
  const v = Math.round((Number(n) || d) / 16) * 16;
  return Math.min(1536, Math.max(512, v));
};

async function retry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) {
      last = e;
      const m = errMsg(e);
      if (isSafety(m) || isQuota(m) || !isTransient(m) || i === tries - 1) throw e;
      await wait(350 + i * 600 + Math.random() * 250);
    }
  }
  throw last;
}

// FLUX models are English-first: translate other scripts (Kannada, Hindi, Tamil, ...) so nothing is lost.
async function toEnglish(env: Env, idea: string): Promise<string> {
  const nonLatin = (idea.match(/[^\u0000-\u024F\s\d\p{P}]/gu) || []).length;
  if (nonLatin / Math.max(1, idea.length) < 0.15) return idea;
  for (const model of [SMART, FAST]) {
    try {
      const r = await run(env, model, {
        messages: [
          { role: "system", content: "Translate the image description into natural English. Keep EVERY detail, number, colour, name and relationship exactly. Output only the translation." },
          { role: "user", content: idea },
        ],
        max_tokens: 400,
        temperature: 0.1,
      });
      const t = extractText(r).trim().replace(/^[\"']|[\"']$/g, "");
      if (t.length > 1) return t.slice(0, 1500);
    } catch { /* try next model */ }
  }
  return idea;
}

// The user's own words are ALWAYS kept word for word. The AI may only append finishing details
// (lighting, lens, mood, quality), so it can no longer change, drop or invent the subject.
const BAD_FRAMING = /fish.?eye|circular|\bround\b|porthole|peep.?hole|spherical|vignett|360|panoram|distort|barrel|kaleidoscop|tondo|globe|ultra.?wide|wide.?angle/i;
async function finishingTouches(env: Env, idea: string): Promise<string | null> {
  if (idea.trim().split(/\s+/).length > 45) return null; // already a detailed prompt
  try {
    const r = await run(env, FAST, {
      messages: [
        { role: "system", content: "You finish image prompts. The user gives an image idea. Reply with ONLY a short comma-separated list (max 25 words) of EXTRA visual qualities to append: lighting, lens or camera, composition, mood, rendering quality. Rules: never repeat, restate, rename or contradict anything in the idea; never add new people, animals, objects, text or colours; NEVER use fisheye, circular or round framing, vignette, porthole, panoramic, 360, wide-angle or any lens distortion (always a normal rectangular full-frame photo); no full sentences; no quotes; no preface." },
        { role: "user", content: idea },
      ],
      max_tokens: 80,
      temperature: 0.4,
    });
    const t = extractText(r).trim().split("\n")[0].replace(/^(extra|details|prompt)\s*:\s*/i, "").replace(/^[\"']|[\"']$/g, "").trim();
    if (t.length < 8 || t.length > 260 || /sorry|cannot|can't|as an ai|here is|here's/i.test(t)) return null;
    // drop any lens/framing term that makes the model paint a round or distorted picture
    const clean = t.split(",").map((x) => x.trim()).filter((x) => x && !BAD_FRAMING.test(x)).join(", ");
    return clean.length < 8 ? null : clean;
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

async function characterRewrite(env: Env, idea: string): Promise<string | null> {
  for (const model of [SMART, FAST]) {
    try {
      const r = await run(env, model, {
        messages: [
          { role: "system", content: "Rewrite the image request for an image generator. If it names a fictional character (anime, manga, cartoon, game, film), replace the name and franchise with a detailed visual description of how the character looks (hair, face marks, outfit, accessories, colours, pose) and keep the requested art style, defaulting to anime style for anime characters. Never output proper names of characters, shows or brands. Keep it family-friendly and under 60 words. If the request is not about a character, return it lightly cleaned up. Output only the prompt, no preface."},
          { role: "user", content: idea },
        ],
        max_tokens: 160,
        temperature: 0.3,
      });
      const t = extractText(r).trim().replace(/^[\"']|[\"']$/g, "");
      if (t.length > 8 && !/sorry|cannot|can't|as an ai|SAFE_REJECT/i.test(t)) return t.slice(0, 1200);
    } catch { /* try next model */ }
  }
  return null;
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
    if (!idea) return json({ error: "Please enter an image prompt.", code: "IMAGE_NO_PROMPT" }, 400);
    if (idea.length > 2048) return json({ error: "Prompt is too long (max 2048 characters).", code: "IMAGE_NO_PROMPT" }, 400);
    const w = snap(body.width, 1024), h = snap(body.height, 1024);

    // 1) understand the request exactly as written (English), 2) optionally add finishing touches after it.
    const english = await toEnglish(env, idea);
    let prompt = english;
    let adjusted = english !== idea;
    if (body.enhance) {
      const extra = await finishingTouches(env, english);
      if (extra) { prompt = `${english.replace(/[\s,;]+$/, "")}${/[.!?]$/.test(english) ? "" : "."} ${extra}, full rectangular frame, standard lens`; adjusted = true; }
    }
    prompt = prompt.slice(0, 2000);

    // Cheapest good model first (saves the daily free allowance), the strongest one last. Each gets one quick retry for
    // "busy" errors before the next model is tried. Change the order here if you prefer pure speed.
    const chain = (p: string): Array<{ name: string; go: () => Promise<any> }> => [
      { name: "klein4b", go: () => klein(env, KLEIN4, p, w, h) },
      { name: "schnell", go: () => run(env, SCHNELL, { prompt: p, steps: 4 }) },
      { name: "lucid", go: () => run(env, LUCID, { prompt: p, width: w, height: h, guidance: 4.5, num_steps: 24 }) },
      { name: "klein9b", go: () => klein(env, KLEIN9, p, w, h) },
    ];
    type Out = { img: string | null; model: string; safety: boolean; quota: boolean; errors: string[] };
    const attempt = async (p: string): Promise<Out> => {
      const errors: string[] = [];
      let hitSafety = false;
      for (const step of chain(p)) {
        try {
          const img = pickImage(await retry(step.go, 2));
          if (img) return { img, model: step.name, safety: false, quota: false, errors };
          errors.push(step.name + ": no image returned");
        } catch (e) {
          const m = errMsg(e);
          errors.push(step.name + ": " + m);
          if (isQuota(m)) return { img: null, model: "", safety: false, quota: true, errors };
          if (isSafety(m)) hitSafety = true; // another model may accept it, so keep going
        }
      }
      return { img: null, model: "", safety: hitSafety, quota: false, errors };
    };

    let out = await attempt(prompt);
    if (!out.img && out.safety) {
      // named characters (anime, cartoons, games) are often blocked by name: describe how they look instead
      const look = await characterRewrite(env, english);
      if (look) { prompt = look; adjusted = true; out = await attempt(prompt); }
    }
    if (!out.img && out.safety) {
      const safe = await safeRewrite(env, english);
      if (safe) { prompt = safe; adjusted = true; out = await attempt(prompt); }
    }
    if (out.img) return json({ success: true, image: out.img, promptUsed: prompt, promptAdjusted: adjusted, model: out.model });
    if (out.safety)
      return json({ error: "This image request could not be safely generated. Try a different description.", code: "IMAGE_PROMPT_REJECTED" }, 400);
    console.error("image generation failed", out.errors);
    if (out.quota)
      return json({ error: "Today's free AI allowance is used up. It resets at 00:00 UTC, or switch the Worker to the Workers Paid plan.", code: "AI_QUOTA" }, 429);
    return json({ error: "The image servers are busy right now. Please try again in a moment.", detail: out.errors[0] || "", code: "IMAGE_BUSY" }, 503);
  } catch (e) {
    return json({ error: "Could not generate the image: " + errMsg(e), code: "IMAGE_FAILED" }, 500);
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
const BINARY_MSG = "That is a binary file type I cannot write as text here. Ask for it in plain words instead, for example 'create a gif saying Happy Birthday', 'create an mp3 of ...', 'create a png of ...', or attach a file and say 'convert to ...'. PDF, Word, Excel, PowerPoint, CSV, text and code files work with /file too.";

function fileSystem(hint: string, name: string): string {
  return (
    "You are the file generator of Legend AI. You create complete, ready-to-use files. Reply in EXACTLY this layout and nothing else:\n" +
    "FILENAME: <short-name.ext>\n=====\n<the full file content>\n\n" +
    "Rules: no explanations, no markdown code fences around the content, no text before FILENAME or after the content. " +
    (hint ? `The extension MUST be .${hint}. ` : "Choose the most suitable extension for what the user asked. ") +
    "Content rules by type:\n" +
    "- pdf, docx: write the document in Markdown (# title, ## headings, paragraphs, - bullets, 1. numbered lists, **bold**, | tables |). Make it complete, well structured and professional.\n" +
    "- pptx: Markdown slides. Line 1 '# Deck title'. Line 2 a one-sentence subtitle. Line 3 'Theme: #BACKGROUND #ACCENT' (two hex colours that suit the topic: a deep background and a bright accent). Line 4 'Image: <describe a wide picture that fits the whole topic, no text in it>'. " +
    "Then every slide is: '## Slide title', then 'Image: <5-12 words describing a photo or illustration that matches THIS slide's topic, no text in it>', then ONE normal paragraph of 2-3 informative sentences (35-60 words, real facts, no bullet sign), then 3-5 '- ' bullets with concrete facts, each under 18 words. A slide may instead hold one | table | with the same number of cells in every row. Optionally a 'Notes: <what the presenter should say>' line. Use 8-12 slides unless asked otherwise, with a clear story from introduction to conclusion.\n" +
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
  if (!base) base = idea.replace(/[^\w ]+/g, " ").trim().split(/\s+/).slice(0, 4).join("-").toLowerCase().slice(0, 40) || "legend-ai-file";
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
        const out = parseFile(extractText(await run(env, model, { messages, max_tokens: 6000, temperature: 0.4 })), hint, idea);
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


/* ---------- editing uploaded files: plan + rewrite (the browser builds the final file) ---------- */
type TPlan = { label: string; task: string; ext: string; instruction: string; style: Record<string, string> };
const HEX = /^#?[0-9a-f]{6}$/i;
const cleanStyle = (o: any): Record<string, string> => {
  const r: Record<string, string> = {};
  if (!o || typeof o !== "object") return r;
  for (const [src, dst] of [["bg", "bg"], ["background", "bg"], ["text", "tx"], ["font_color", "tx"], ["heading", "hd"], ["accent", "hd"]] as const)
    if (typeof o[src] === "string" && HEX.test(o[src].trim())) r[dst] = o[src].trim().replace("#", "").toLowerCase();
  if (typeof o.font === "string" && o.font.trim() && o.font.length < 40) r.face = o.font.trim();
  return r;
};

async function planTransform(env: Env, instruction: string, name: string, ext: string, target: string): Promise<TPlan[]> {
  const sys =
    "You plan edits of a user's uploaded file. Reply with ONLY valid JSON, no markdown: " +
    '{"outputs":[{"label":string (1-2 words for the file name),"task":"keep"|"shorten"|"expand"|"rewrite","instruction":string (the exact change to make to the WORDS, empty for keep),"ext":string (file extension this output should have, or ""),"style":{"bg":"#RRGGBB or empty","text":"#RRGGBB or empty","heading":"#RRGGBB or empty","font":"font name or empty"}}]}. ' +
    "Rules: one output per file the user wants (max 3). task keep = the words stay exactly as in the original (only look/format changes). " +
    "If the user wants it explained more briefly, shorter, summarised or simpler use shorten. If they want more detail or a fuller explanation use expand. Translation, grammar fixes or other edits use rewrite. " +
    "If the user asks for a brief/changed version AND another file with the full information, output two files: the changed one first, then a keep file for the full information (unless they say to expand it). " +
    "Colours must be #RRGGBB hex (convert names like dark blue to hex). Leave style values empty when the user did not ask for them; style given for one file only goes in that file's output unless the user wants it for all.";
  const user = `User request: ${instruction}\nUploaded file: ${name} (${ext || "unknown"}).\nRequested output format: ${target || "not specified"}`;
  for (const model of [SMART, FAST]) {
    try {
      const raw = extractText(await run(env, model, { messages: [{ role: "system", content: sys }, { role: "user", content: user }], max_tokens: 700, temperature: 0.1 }));
      const plan = parseJsonLoose(raw);
      const list = (Array.isArray(plan.outputs) ? plan.outputs : []).slice(0, 3).map((o: any): TPlan => ({
        label: String(o.label || "").replace(/[^\w\- ]+/g, "").trim().slice(0, 24),
        task: ["keep", "shorten", "expand", "rewrite"].includes(o.task) ? o.task : "rewrite",
        ext: String(o.ext || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6),
        instruction: String(o.instruction || "").slice(0, 600),
        style: cleanStyle(o.style),
      }));
      if (list.length) return list;
    } catch (e) { console.error("plan transform failed", model, errMsg(e)); }
  }
  return [{ label: "", task: /\b(brief|short|summar|concise|condense)/i.test(instruction) ? "shorten" : /\b(detail|expand|elaborate|more)/i.test(instruction) ? "expand" : "rewrite", ext: "", instruction, style: {} }];
}

async function rewriteText(env: Env, p: TPlan, text: string, instruction: string): Promise<string> {
  const how =
    p.task === "shorten"
      ? "Rewrite the document as a brief, clear version: keep every main point and key fact, remove repetition and minor detail, and aim for roughly one third to one half of the original length unless the user asked for something else."
      : p.task === "expand"
        ? "Rewrite the document as a fuller, more detailed version: keep every original fact, explain each point more clearly (definitions, short examples), and never invent statistics, names or quotes."
        : "Edit the document exactly as the user asks and change nothing else.";
  const sys =
    `You edit documents. ${how} Keep the document's structure using Markdown: '# ' title, '## ' headings, paragraphs, '- ' bullets, '1. ' numbered lists and | tables | where the original had them. ` +
    "Write in the same language as the document unless the user asks for a translation. Output ONLY the edited document in Markdown: no explanations, no code fences around it.";
  const user = `User request: ${instruction}\n${p.instruction ? "This file: " + p.instruction + "\n" : ""}\n=== DOCUMENT ===\n${text}`;
  let last: unknown;
  for (const model of [SMART, FAST]) {
    try {
      let t = extractText(await run(env, model, { messages: [{ role: "system", content: sys }, { role: "user", content: user }], max_tokens: 6000, temperature: 0.3 })).trim();
      const fence = t.match(/^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n?```$/);
      if (fence) t = fence[1].trim();
      if (t.length >= 10) return t;
    } catch (e) { last = e; console.error("rewrite failed", model, errMsg(e)); }
  }
  throw new Error("The AI could not rewrite this file" + (last ? ": " + errMsg(last) : "."));
}

async function transformFile(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { instruction?: string; text?: string; name?: string; ext?: string; target?: string };
    const instruction = String(body.instruction || "").trim().slice(0, 1500);
    const full = String(body.text || "");
    if (!instruction) return json({ error: "Tell me what to change." }, 400);
    if (full.trim().length < 2) return json({ error: "The file has no readable text." }, 400);
    const text = full.slice(0, 16000);
    const plan = await planTransform(env, instruction, String(body.name || "file").slice(0, 120), String(body.ext || "").slice(0, 8), String(body.target || "").slice(0, 8));
    const outputs = await Promise.all(
      plan.map(async (p) => ({
        label: p.label, task: p.task, ext: p.ext, style: p.style,
        content: p.task === "keep" ? null : await rewriteText(env, p, text, instruction),
      })),
    );
    return json({ success: true, outputs, truncated: full.length > text.length });
  } catch (e) {
    return json({ error: "Could not edit the file: " + errMsg(e) }, 500);
  }
}

/* ---------- plans for media files the browser renders: spoken script, melody notes, GIF layout ---------- */
async function planMedia(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { kind?: string; prompt?: string };
    const prompt = String(body.prompt || "").trim().slice(0, 700);
    if (!prompt) return json({ error: "Describe what to make." }, 400);
    const kind = body.kind;
    if (kind === "speech") {
      let lastErr: unknown;
      for (const model of [SMART, FAST]) {
        try {
          const t = extractText(await run(env, model, {
            messages: [
              { role: "system", content: "You write a spoken script for a text-to-speech voice. Output ONLY the words to be spoken: plain sentences, no headings, no Markdown, no stage directions, no emojis. Natural, clear and accurate, about 120-220 words unless the user asks for another length (never more than 260 words). Write in the language the user used." },
              { role: "user", content: prompt },
            ],
            max_tokens: 700, temperature: 0.5,
          })).trim().replace(/[*#_`>]+/g, "");
          if (t.length > 10) return json({ success: true, text: t.slice(0, 2200) });
        } catch (e) { lastErr = e; }
      }
      return json({ error: "Could not write the narration: " + errMsg(lastErr) }, 500);
    }
    if (kind === "melody") {
      for (const model of [SMART, FAST]) {
        try {
          const r = extractText(await run(env, model, {
            messages: [
              { role: "system", content: 'You compose short music for a synthesiser. Output ONLY JSON: {"title":string,"tempo":number (60-180),"wave":"sine"|"triangle"|"square"|"sawtooth","notes":[[note,beats],...],"bass":[[note,beats],...]}. note is like "C4", "F#3", "Bb4" or "R" for a rest; beats is 0.25, 0.5, 1, 1.5, 2, 3 or 4. 24-64 notes forming a real tune with a clear rhythm that matches the request (lullaby slow and soft, alarm short and sharp, happy tune major key, etc.). bass is optional, 4-16 low notes (octave 2-3) that fit the chords. Total length 10-40 seconds.' },
              { role: "user", content: prompt },
            ],
            max_tokens: 1800, temperature: 0.7,
          }));
          const j = parseJsonLoose(r);
          const fix = (a: any): [string, number][] =>
            (Array.isArray(a) ? a : []).slice(0, 160).map((x: any) => [String(Array.isArray(x) ? x[0] : x?.note || "R").slice(0, 4), clampN(Number(Array.isArray(x) ? x[1] : x?.beats) || 1, 0.125, 8)] as [string, number]);
          const notes = fix(j.notes);
          if (notes.length >= 4) return json({ success: true, title: String(j.title || "melody").slice(0, 40), tempo: clampN(Number(j.tempo) || 110, 50, 220), wave: ["sine", "triangle", "square", "sawtooth"].includes(j.wave) ? j.wave : "triangle", notes, bass: fix(j.bass) });
        } catch (e) { console.error("melody plan failed", model, errMsg(e)); }
      }
      return json({ error: "Could not compose this tune." }, 500);
    }
    if (kind === "gif") {
      for (const model of [SMART, FAST]) {
        try {
          const r = extractText(await run(env, model, {
            messages: [
              { role: "system", content: 'You plan an animated GIF. Output ONLY JSON. If the request is about words/greetings/a message (e.g. "happy birthday", "good morning", "congratulations") use {"mode":"text","text":string (max 40 chars, may include one emoji),"anim":"bounce"|"pulse"|"shake"|"blink"|"fade"|"slide"|"typewriter"|"rainbow"|"wave","bg":["#RRGGBB","#RRGGBB"] (two colours that suit the mood),"fg":"#RRGGBB" (high contrast with bg)}. For any picture/scene/animal/object request use {"mode":"frames","frames":[4 different image descriptions, each a complete visual prompt of the same subject in a slightly different pose, moment or angle, no text in the image]}.' },
              { role: "user", content: prompt },
            ],
            max_tokens: 500, temperature: 0.5,
          }));
          const j = parseJsonLoose(r);
          if (j.mode === "text" && j.text) return json({ success: true, mode: "text", text: String(j.text).slice(0, 60), anim: String(j.anim || "bounce"), bg: Array.isArray(j.bg) ? j.bg.slice(0, 2).map(String) : [], fg: String(j.fg || "") });
          if (Array.isArray(j.frames) && j.frames.length >= 2) return json({ success: true, mode: "frames", frames: j.frames.slice(0, 5).map((x: unknown) => String(x).slice(0, 400)) });
        } catch (e) { console.error("gif plan failed", model, errMsg(e)); }
      }
      return json({ error: "Could not plan this GIF." }, 500);
    }
    return json({ error: "Unknown media kind." }, 400);
  } catch (e) {
    return json({ error: "Could not plan the file: " + errMsg(e) }, 500);
  }
}

/* ---------- video: AI storyboard (script + shot prompts + narration) ---------- */
const clampN = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function parseJsonLoose(raw: string): any {
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error("no JSON in model reply");
  const cut = raw.slice(a, b + 1);
  try { return JSON.parse(cut); } catch {
    return JSON.parse(cut.replace(/,\s*([}\]])/g, "$1").replace(/[\u201C\u201D]/g, '"'));
  }
}

async function planVideo(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { prompt?: string; duration?: number; scenes?: number; clip?: boolean; clipSeconds?: number };
    const idea = String(body.prompt || "").trim().slice(0, 1500);
    if (!idea) return json({ error: "Please describe your video." }, 400);
    const total = clampN(Number(body.duration) || 30, 10, 120);
    const n = body.scenes ? clampN(Math.round(Number(body.scenes)), 1, 10) : clampN(Math.round(total / 9), 3, 8);
    const per = Math.round(Number(body.clipSeconds) || total / n);

    const ask =
      `Create a ${total}-second video storyboard with exactly ${n} shots about: "${idea}". ` +
      `Return ONLY valid JSON, no markdown: {"title":string,"style":string (ONE line shared by every shot: medium, colour palette, lens, lighting),` +
      `"scenes":[{"heading":string (max 6 words),"caption":string (max 18 words),` +
      `"narration":string (1-2 spoken sentences, about ${per} seconds when read aloud),` +
      `"imagePrompt":string (one detailed still frame of the shot, no text in the image),` +
      `"videoPrompt":string (see rules),"accent":"#rrggbb"}]}. ` +
      `videoPrompt rules: ONE paragraph, 45-90 words, present tense, written for a text-to-video AI that sees ONLY this shot. ` +
      `Start with the main subject and its exact action, then describe the setting, the camera movement (slow dolly-in, tracking shot, aerial, handheld...), ` +
      `lighting and colour, visible motion details, and the natural sounds you would hear. Repeat the key visual details of recurring subjects in every shot so they look the same. ` +
      `No on-screen text, no logos, no real celebrities. Show real, recognisable, factually accurate visuals for the topic. ` +
      `When the topic involves people or work, show realistic, natural-looking humans actually doing the exact task (hands, tools, believable workplace, natural body motion, calm expressions). ` +
      `Shots must follow a clear story arc and each must look different from the others.`;

    for (const model of [FAST, SMART]) {
      try {
        const r = extractText(await run(env, model, {
          messages: [{ role: "system", content: "You are a film director and scriptwriter. Output strict JSON only." }, { role: "user", content: ask }],
          max_tokens: 2800,
          temperature: 0.55,
        }));
        const plan = parseJsonLoose(r);
        const style = String(plan.style || "cinematic, natural light, sharp detail").slice(0, 200);
        const scenes = (Array.isArray(plan.scenes) ? plan.scenes : []).slice(0, n).map((s: any, i: number) => ({
          heading: String(s.heading || `Part ${i + 1}`).slice(0, 60),
          caption: String(s.caption || "").slice(0, 160),
          narration: String(s.narration || s.caption || "").slice(0, 400),
          imagePrompt: String(s.imagePrompt || `${idea}, scene ${i + 1}, cinematic`).slice(0, 600),
          videoPrompt: String(s.videoPrompt || s.imagePrompt || `${idea}, scene ${i + 1}`).slice(0, 1400),
          accent: /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : "#22d3ee",
        }));
        if (scenes.length >= 1) return json({ success: true, title: String(plan.title || idea).slice(0, 70), style, scenes });
      } catch (e) {
        console.error("plan failed", model, errMsg(e));
      }
    }
    // Fallback so the studio always works.
    const arc = ["The Beginning", "The Rise", "The Challenge", "The Impact", "The Future"];
    const scenes = Array.from({ length: n }, (_, i) => ({
      heading: arc[i % arc.length],
      caption: idea,
      narration: `${idea}. ${arc[i % arc.length]}.`,
      imagePrompt: `${idea}, ${arc[i % arc.length]}, cinematic lighting, highly detailed`,
      videoPrompt: `${idea}, ${arc[i % arc.length]}. Smooth slow camera movement, natural lighting, realistic motion, sharp detail.`,
      accent: ["#22d3ee", "#a78bfa", "#f472b6", "#fbbf24", "#4ade80"][i % 5],
    }));
    return json({ success: true, title: idea.slice(0, 70), style: "cinematic, natural light, sharp detail", scenes, fallback: true });
  } catch (e) {
    return json({ error: "Could not write the video script: " + errMsg(e) }, 500);
  }
}

/* ---------- video: REAL text-to-video clips (Cloudflare AI Gateway third-party models) ---------- */
// Billed from AI Gateway credits (Unified Billing). If the account has no credits the app falls back to image scenes.
const VIDEO_FAST = "lightricks/ltx-2-3-fast"; // low cost, ~$0.03/s at 720p, sound included, 6-20 s clips
const VIDEO_BEST = "klingai/kling-v4"; //        top quality, ~$0.157/s at 720p, 3-30 s clips

function videoInput(model: string, v: { prompt: string; seconds: number; port: boolean; hd: boolean; audio: boolean }): Record<string, unknown> {
  if (model === VIDEO_BEST)
    return { prompt: v.prompt, duration: clampN(Math.round(v.seconds), 3, 30), aspect_ratio: v.port ? "9:16" : "16:9", resolution: v.hd ? "1080p" : "720p" };
  return {
    prompt: v.prompt,
    duration: clampN(Math.round(v.seconds / 2) * 2, 6, 20), // LTX accepts 6,8,...,20
    resolution: v.port ? (v.hd ? "1080x1920" : "720x1280") : (v.hd ? "1920x1080" : "1280x720"),
    fps: 24,
    generate_audio: v.audio,
  };
}

function pickVideoUrl(r: any, depth = 0): string | null {
  if (!r || depth > 4) return null;
  if (typeof r === "string") return /^https?:\/\//i.test(r) ? r : null;
  if (Array.isArray(r)) { for (const x of r) { const u = pickVideoUrl(x, depth + 1); if (u) return u; } return null; }
  if (typeof r === "object") {
    for (const k of ["video", "url", "video_url", "output", "result", "content", "data"]) {
      if (k in r) { const u = pickVideoUrl(r[k], depth + 1); if (u) return u; }
    }
  }
  return null;
}

// Errors that will not fix themselves for the next clip (credits, access, wrong input): stop trying video.
const isVideoFatal = (m: string): boolean =>
  /credit|balance|billing|payment|insufficient|unified|unauthori[sz]ed|forbidden|permission|no such model|unknown model|model not found|not enabled|not available|7003|\b(401|402|403|404)\b/i.test(m);

async function aiVideo(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { prompt?: string; duration?: number; ratio?: string; quality?: string; hd?: boolean; audio?: boolean };
    const prompt = String(body.prompt || "").trim().slice(0, 4000);
    if (!prompt) return json({ error: "Describe the shot first.", code: "VIDEO_NO_PROMPT" }, 400);
    const v = {
      prompt,
      seconds: clampN(Number(body.duration) || 8, 3, 20),
      port: body.ratio === "9:16",
      hd: !!body.hd,
      audio: body.audio !== false,
    };
    const order = body.quality === "best" ? [VIDEO_BEST, VIDEO_FAST] : [VIDEO_FAST];
    const gateway = { gateway: { id: env.AI_GATEWAY || "default" } };

    let lastError = "";
    for (const model of order) {
      try {
        const res = await run(env, model, videoInput(model, v), gateway);
        const state = String(res?.state ?? "");
        if (state && !/complete|succe|done/i.test(state)) throw new Error(`Video job ${state}${res?.error ? ": " + JSON.stringify(res.error) : ""}`);
        const url = pickVideoUrl(res);
        if (!url) throw new Error("The video model returned no video link.");
        const up = await fetch(url);
        if (!up.ok || !up.body) throw new Error("Could not download the finished clip.");
        return new Response(up.body, {
          headers: {
            ...CORS,
            "Content-Type": up.headers.get("content-type") || "video/mp4",
            "Cache-Control": "no-store",
            "X-Video-Model": model,
            "Access-Control-Expose-Headers": "X-Video-Model",
          },
        });
      } catch (e) {
        lastError = errMsg(e);
        console.error("video model failed", model, lastError);
        if (isVideoFatal(lastError) && model === order[order.length - 1]) break;
      }
    }
    if (isVideoFatal(lastError))
      return json({ error: "AI video is not available on this Cloudflare account yet (it needs AI Gateway credits).", detail: lastError, code: "VIDEO_UNAVAILABLE" }, 402);
    return json({ error: "This clip could not be generated.", detail: lastError, code: "VIDEO_FAILED" }, 502);
  } catch (e) {
    return json({ error: "Could not create the clip: " + errMsg(e), code: "VIDEO_FAILED" }, 500);
  }
}

async function speak(request: Request, env: Env): Promise<Response> {
  try {
    const body = (await request.json()) as { text?: string; lang?: string };
    const text = String(body.text || "").trim().slice(0, 600);
    if (!text) return json({ error: "No text to speak." }, 400);
    const lang = String(body.lang || "en").toLowerCase().slice(0, 2);
    const attempts: [string, Record<string, unknown>][] =
      lang === "es"
        ? [[TTS_ES, { text, speaker: "aquila", encoding: "mp3" }], [TTS_EN, { text, speaker: "luna", encoding: "mp3" }]]
        : [[TTS_EN, { text, speaker: "luna", encoding: "mp3" }], [TTS_FALLBACK, { text, speaker: "angus", encoding: "mp3" }]];
    let lastError: unknown = null;
    for (const [model, input] of attempts) {
      try {
        const r = await run(env, model, input, { returnRawResponse: true });
        let bytes: Uint8Array | null = null;
        if (r instanceof Response) {
          if (!r.ok) throw new Error((await r.text()).slice(0, 300) || "HTTP " + r.status);
          bytes = new Uint8Array(await r.arrayBuffer());
        }
        else if (r instanceof ReadableStream) bytes = new Uint8Array(await new Response(r).arrayBuffer());
        else if (r instanceof ArrayBuffer) bytes = new Uint8Array(r);
        else if (r instanceof Uint8Array) bytes = r;
        else if (typeof r === "string") return json({ success: true, audio: r, mime: "audio/mpeg" });
        else if (r?.audio) return json({ success: true, audio: toB64(r.audio), mime: "audio/mpeg" });
        if (bytes && bytes.length > 100) return json({ success: true, audio: toB64(bytes), mime: "audio/mpeg" });
        lastError = new Error("No audio returned.");
      } catch (e) {
        lastError = e;
        console.error("tts model failed", model, errMsg(e));
      }
    }
    return json({ error: "Voice generation failed: " + errMsg(lastError) }, 500);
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
      { type: "text", text: `You are Legend AI. The user's name is ${String(body.playerName || "friend").slice(0, 80)}. Analyze the images together (in the given order) and answer only from what is visible; say when something is unclear. Question: ${question}` },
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
