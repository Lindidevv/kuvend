import { memo, useEffect, useState, type CSSProperties, type ComponentType } from "react";
import {
  AudioLines,
  Bot,
  Bug,
  CalendarDays,
  CandlestickChart,
  CircleHelp,
  Clapperboard,
  Database,
  FlaskConical,
  Gauge,
  ImageIcon,
  Languages,
  LayoutDashboard,
  Mail,
  MapPinned,
  Network,
  Newspaper,
  NotebookText,
  Palette,
  Rocket,
  Search,
  Server,
  ServerCrash,
  ShieldCheck,
  Smartphone,
  Trophy,
  Wallet,
  Wrench,
} from "lucide-react";
import {
  siBlender,
  siCloudflare,
  siDiscord,
  siDocker,
  siF1,
  siFigma,
  siGithub,
  siGmail,
  siInstagram,
  siLinear,
  siNetlify,
  siNextdotjs,
  siNodedotjs,
  siNotion,
  siNpm,
  siPostgresql,
  siPython,
  siRailway,
  siReact,
  siReddit,
  siResend,
  siSpotify,
  siStripe,
  siSupabase,
  siTailscale,
  siTailwindcss,
  siTelegram,
  siTiktok,
  siTypescript,
  siUbuntu,
  siVercel,
  siVite,
  siWhatsapp,
  siX,
  siYoutube,
} from "simple-icons";
import claude from "@lobehub/icons-static-svg/icons/claude.svg?raw";
import openai from "@lobehub/icons-static-svg/icons/openai.svg?raw";
import opencode from "@lobehub/icons-static-svg/icons/opencode.svg?raw";
import deepseek from "@lobehub/icons-static-svg/icons/deepseek.svg?raw";
import gemini from "@lobehub/icons-static-svg/icons/gemini.svg?raw";
import qwen from "@lobehub/icons-static-svg/icons/qwen.svg?raw";
import kimi from "@lobehub/icons-static-svg/icons/kimi.svg?raw";
import zhipu from "@lobehub/icons-static-svg/icons/zhipu.svg?raw";
import grok from "@lobehub/icons-static-svg/icons/grok.svg?raw";
import mistral from "@lobehub/icons-static-svg/icons/mistral.svg?raw";
import meta from "@lobehub/icons-static-svg/icons/meta.svg?raw";
import minimax from "@lobehub/icons-static-svg/icons/minimax.svg?raw";
import openrouter from "@lobehub/icons-static-svg/icons/openrouter.svg?raw";
import ollama from "@lobehub/icons-static-svg/icons/ollama.svg?raw";
import nvidia from "@lobehub/icons-static-svg/icons/nvidia.svg?raw";
import xiaomi from "@lobehub/icons-static-svg/icons/xiaomimimo.svg?raw";
import hunyuan from "@lobehub/icons-static-svg/icons/hunyuan.svg?raw";
import bytedance from "@lobehub/icons-static-svg/icons/bytedance.svg?raw";
import cohere from "@lobehub/icons-static-svg/icons/cohere.svg?raw";
import microsoft from "@lobehub/icons-static-svg/icons/microsoft.svg?raw";
import amazon from "@lobehub/icons-static-svg/icons/nova.svg?raw";
import stepfun from "@lobehub/icons-static-svg/icons/stepfun.svg?raw";
import { api, type AgentId } from "./api";
import { cx, Sigil } from "./ui";

// Logos, all drawn in one colour (white by default): the AI providers behind each agent and model
// (LobeHub's icon set), the tools a chat is about (Simple Icons), and a project's own favicon.

const PROVIDER_SVG = { anthropic: claude, openai, opencode, deepseek, google: gemini, qwen, moonshot: kimi, zhipu, xai: grok, mistral, meta, minimax, openrouter, ollama, nvidia, xiaomi, hunyuan, bytedance, cohere, microsoft, amazon, stepfun };
export type Provider = keyof typeof PROVIDER_SVG;
export const PROVIDER_NAME: Record<Provider, string> = { anthropic: "Anthropic", openai: "OpenAI", opencode: "OpenCode", deepseek: "DeepSeek", google: "Google", qwen: "Qwen", moonshot: "Moonshot", zhipu: "Z.ai", xai: "xAI", mistral: "Mistral", meta: "Meta", minimax: "MiniMax", openrouter: "OpenRouter", ollama: "Ollama", nvidia: "NVIDIA", xiaomi: "Xiaomi", hunyuan: "Tencent", bytedance: "ByteDance", cohere: "Cohere", microsoft: "Microsoft", amazon: "Amazon", stepfun: "StepFun" };

// The LobeHub files draw in currentColor at 1em; this keeps the paths and lets CSS size and colour them.
const inner = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<title>[\s\S]*?<\/title>/, "");
const PROVIDER_INNER = Object.fromEntries(Object.entries(PROVIDER_SVG).map(([k, v]) => [k, inner(v)])) as Record<Provider, string>;

export function ProviderLogo({ provider, className, style, label }: { provider: Provider; className?: string; style?: CSSProperties; label?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" className={cx("h-4 w-4 shrink-0", className)} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} dangerouslySetInnerHTML={{ __html: PROVIDER_INNER[provider] }} />;
}

export const AGENT_PROVIDER: Record<AgentId, Provider> = { claude: "anthropic", codex: "openai", opencode: "opencode" };
export function AgentLogo({ agent, className, style }: { agent: AgentId; className?: string; style?: CSSProperties }) {
  return <ProviderLogo provider={AGENT_PROVIDER[agent]} className={className} style={style} />;
}

// Who makes a model, from its name: "opencode/deepseek-v4.1-flash" is DeepSeek, "gpt-5.5-codex" is OpenAI.
export function providerOf(model: string | undefined | null, agent: AgentId): Provider {
  const m = (model ?? "").toLowerCase();
  if (!m) return AGENT_PROVIDER[agent];
  const rules: [RegExp, Provider][] = [
    [/claude|opus|sonnet|haiku|fable|anthropic/, "anthropic"],
    [/deepseek/, "deepseek"],
    [/gemini|gemma|google/, "google"],
    [/qwen|qwq/, "qwen"],
    [/kimi|moonshot/, "moonshot"],
    [/glm|zhipu|z-ai|zai/, "zhipu"],
    [/grok|xai/, "xai"],
    [/mistral|devstral|codestral|magistral/, "mistral"],
    [/llama|meta/, "meta"],
    [/minimax/, "minimax"],
    [/nemotron|nvidia/, "nvidia"],
    [/mimo|xiaomi/, "xiaomi"],
    [/hunyuan|hy\d/, "hunyuan"],
    [/doubao|seed-|bytedance/, "bytedance"],
    [/command-|cohere/, "cohere"],
    [/phi-|microsoft/, "microsoft"],
    [/nova-|amazon/, "amazon"],
    [/step-|stepfun/, "stepfun"],
    [/openrouter/, "openrouter"],
    [/ollama/, "ollama"],
    [/gpt|codex|o\d|openai/, "openai"],
  ];
  return rules.find(([re]) => re.test(m))?.[1] ?? AGENT_PROVIDER[agent];
}

// ---------- what a chat is about ----------

type Brand = { path: string; title: string };
type Topic = { kind: "brand"; brand: Brand } | { kind: "icon"; Icon: ComponentType<{ className?: string; strokeWidth?: number }>; title: string } | { kind: "provider"; provider: Provider };

// Tools named in a title win (they're the most specific), then the kind of work, then an AI named in it.
const BRANDS: [RegExp, Brand][] = [
  [/\bgithub\b|\bpull request|\bpr #?\d/, siGithub],
  [/\bnext(\.?js)?\b/, siNextdotjs],
  [/\bsupabase\b/, siSupabase],
  [/\brailway\b/, siRailway],
  [/\bcloudflare\b|\bworkers?\b/, siCloudflare],
  [/\bvercel\b/, siVercel],
  [/\bnetlify\b/, siNetlify],
  [/\btelegram\b/, siTelegram],
  [/\bwhatsapp\b/, siWhatsapp],
  [/\btiktok\b/, siTiktok],
  [/\byoutube\b|\bshorts\b/, siYoutube],
  [/\binstagram\b|\big\b/, siInstagram],
  [/\btwitter\b|\bx (post|api)\b|\btweet/, siX],
  [/\breddit\b/, siReddit],
  [/\bdiscord\b/, siDiscord],
  [/\bspotify\b/, siSpotify],
  [/\bstripe\b/, siStripe],
  [/\bresend\b/, siResend],
  [/\bgmail\b/, siGmail],
  [/\blinear\b/, siLinear],
  [/\bnotion\b/, siNotion],
  [/\bfigma\b/, siFigma],
  [/\bdocker\b|\bcontainer/, siDocker],
  [/\bpython\b|\bdjango\b|\bfastapi\b/, siPython],
  [/\btypescript\b|\bts\b/, siTypescript],
  [/\breact\b/, siReact],
  [/\btailwind\b/, siTailwindcss],
  [/\bvite\b/, siVite],
  [/\bnode(\.?js)?\b/, siNodedotjs],
  [/\bnpm\b|\bpublish\b/, siNpm],
  [/\bpostgres|\bpsql\b/, siPostgresql],
  [/\btailscale\b/, siTailscale],
  [/\bubuntu\b|\blinux\b/, siUbuntu],
  [/\bblender\b/, siBlender],
  [/\bf1\b|formula ?1/, siF1],
];
const PROVIDERS: [RegExp, Provider][] = [
  [/\bclaude\b|\banthropic\b|\bhaiku\b|\bopus\b|\bsonnet\b/, "anthropic"],
  [/\bcodex\b|\bopenai\b|\bgpt/, "openai"],
  [/\bopencode\b/, "opencode"],
  [/\bdeepseek\b/, "deepseek"],
  [/\bgemini\b/, "google"],
  [/\bgroq\b|\bollama\b/, "ollama"],
];
const TOPICS: [RegExp, Topic & { kind: "icon" }][] = [
  [/outage|\bdown\b|blank site|\b5\d\d\b|oom|memory starv/, { kind: "icon", Icon: ServerCrash, title: "Outage" }],
  [/\bbug|\berror|\bfix|broken|crash|not (showing|working|loading)|fails?\b|issue/, { kind: "icon", Icon: Bug, title: "Bug" }],
  [/design|redesign|\bui\b|\bux\b|layout|style|theme|animation|mascot|logo/, { kind: "icon", Icon: Palette, title: "Design" }],
  [/video|film|clip|reel|explainer|remotion/, { kind: "icon", Icon: Clapperboard, title: "Video" }],
  [/news|article|lajme|stor(y|ies)|headline|dosje|edition/, { kind: "icon", Icon: Newspaper, title: "News" }],
  [/deploy|ship|release|hosting|launch|migrat/, { kind: "icon", Icon: Rocket, title: "Ship" }],
  [/\btests?\b|\btdd\b|\beval/, { kind: "icon", Icon: FlaskConical, title: "Tests" }],
  [/secur|auth|login|sign.?in|password|token|lockout|turnstile/, { kind: "icon", Icon: ShieldCheck, title: "Security" }],
  [/search|k[eë]rko|\bseo\b/, { kind: "icon", Icon: Search, title: "Search" }],
  [/mobile|phone|\bios\b|android|\bapp\b/, { kind: "icon", Icon: Smartphone, title: "Mobile" }],
  [/plan(ner)?\b|calendar|schedule|today|\bday\b|task/, { kind: "icon", Icon: CalendarDays, title: "Planning" }],
  [/trad(e|ing)|stock|market|price|tregu|crypto|signal/, { kind: "icon", Icon: CandlestickChart, title: "Markets" }],
  [/dashboard|analytics|metrics|stats/, { kind: "icon", Icon: LayoutDashboard, title: "Dashboard" }],
  [/graph|graphify|knowledge|topic tree/, { kind: "icon", Icon: Network, title: "Graph" }],
  [/e-?mail|newsletter|inbox|\bmail\b/, { kind: "icon", Icon: Mail, title: "Email" }],
  [/quiz|kuiz|question/, { kind: "icon", Icon: CircleHelp, title: "Quiz" }],
  [/sport|\bnba\b|football|league|liga|match/, { kind: "icon", Icon: Trophy, title: "Sports" }],
  [/\bmap\b|city|visit|travel|xhep/, { kind: "icon", Icon: MapPinned, title: "Places" }],
  [/sound|audio|music|earshot|voice/, { kind: "icon", Icon: AudioLines, title: "Audio" }],
  [/image|photo|picture|icon|portrait/, { kind: "icon", Icon: ImageIcon, title: "Images" }],
  [/database|\bsql\b|\bdb\b|schema|table/, { kind: "icon", Icon: Database, title: "Database" }],
  [/\bvps\b|server|systemd|ssh|backup|disk/, { kind: "icon", Icon: Server, title: "Server" }],
  [/speed|perf|fast|slow|cache/, { kind: "icon", Icon: Gauge, title: "Speed" }],
  [/pay|billing|money|price|wallet|invoice/, { kind: "icon", Icon: Wallet, title: "Payments" }],
  [/translat|albanian|shqip|language|proofread/, { kind: "icon", Icon: Languages, title: "Language" }],
  [/memory|notes|docs|readme|claude\.md|write.?up/, { kind: "icon", Icon: NotebookText, title: "Notes" }],
  [/install|setup|config|skill|hook|settings/, { kind: "icon", Icon: Wrench, title: "Setup" }],
  [/agent|bot|\bai\b|prompt|model|chatbot|pyet/, { kind: "icon", Icon: Bot, title: "AI" }],
];

export function topicOf(title: string): Topic | null {
  const t = title.toLowerCase();
  const brand = BRANDS.find(([re]) => re.test(t));
  if (brand) return { kind: "brand", brand: brand[1] };
  const topic = TOPICS.find(([re]) => re.test(t));
  if (topic) return topic[1];
  const provider = PROVIDERS.find(([re]) => re.test(t));
  return provider ? { kind: "provider", provider: provider[1] } : null;
}

// A project's favicon, fetched once per folder and shared by every chat in it.
const icons = new Map<string, Promise<string | null>>();
function projectIcon(dir: string) {
  if (!icons.has(dir)) icons.set(dir, api<{ icon: string | null }>(`/api/project/icon?path=${encodeURIComponent(dir)}`).then((r) => r?.icon ?? null).catch(() => null));
  return icons.get(dir)!;
}
export function useProjectIcon(dir: string | undefined) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setIcon(null);
    if (dir) void projectIcon(dir).then((i) => live && setIcon(i));
    return () => void (live = false);
  }, [dir]);
  return icon;
}

// The mark on a chat: a tool named in its title, else its project's own icon, else the kind of work.
// Returns null when nothing fits, so the caller keeps the constellation.
export const ChatMark = memo(function ChatMark({ title, dir, size, color }: { title: string; dir?: string; size: number; color: string }) {
  const topic = topicOf(title);
  const icon = useProjectIcon(topic?.kind === "brand" || topic?.kind === "provider" ? undefined : dir);
  const s = { width: size, height: size };
  if (topic?.kind === "brand")
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className="chat-mark text-silk" style={s} role="img" aria-label={topic.brand.title}>
        <path d={topic.brand.path} />
      </svg>
    );
  if (topic?.kind === "provider") return <ProviderLogo provider={topic.provider} className="chat-mark text-silk" style={s} label={PROVIDER_NAME[topic.provider]} />;
  if (icon) return <img src={icon} alt="" className="chat-mark rounded-[22%] object-contain" style={s} />;
  if (topic?.kind === "icon") {
    const { Icon } = topic;
    return (
      <span className="chat-mark grid place-items-center" style={{ ...s, color }} role="img" aria-label={topic.title}>
        <Icon className="h-full w-full" strokeWidth={1.6} />
      </span>
    );
  }
  return null;
});

// A chat's tile: its mark over a faint constellation, so even two chats with the same mark differ.
export function ChatTile({ title, seed, dir, color, mark, sigil, className, children }: { title: string; seed: string; dir?: string; color: string; mark: number; sigil: number; className?: string; children?: React.ReactNode }) {
  return (
    <span className={cx("mark-tile grid shrink-0 place-items-center", className)} style={{ "--c": color } as CSSProperties}>
      <Sigil seed={`${seed}/${title}`} color={color} size={sigil} />
      <ChatMark title={title} dir={dir} size={mark} color={color} />
      {children}
    </span>
  );
}
