import type { AgentProvider } from '../../types/agent'
import type { CSSProperties } from 'react'

// Inline style constants
const AGENT_ICON_PATH_STYLE_1: CSSProperties = { fill: 'var(--agent-openai)' }
const AGENT_ICON_PATH_STYLE_2: CSSProperties = { fill: 'var(--agent-google-blue)' }
const AGENT_ICON_PATH_STYLE_3: CSSProperties = { fill: 'var(--agent-google-green)' }
const AGENT_ICON_PATH_STYLE_4: CSSProperties = { fill: 'var(--agent-google-red)' }
const AGENT_ICON_PATH_STYLE_5: CSSProperties = { fill: 'var(--agent-microsoft)' }
const AGENT_ICON_PATH_STYLE_6: CSSProperties = { fill: 'var(--agent-codeium)' }
const AGENT_ICON_RECT_STYLE_1: CSSProperties = { fill: 'var(--agent-cline-bg)' }
const AGENT_ICON_PATH_STYLE_7: CSSProperties = { stroke: 'var(--agent-cline-accent)' }
const AGENT_ICON_PATH_STYLE_8: CSSProperties = { stroke: 'var(--agent-raycast)' }
// Kagent official mark (brand purple)
const AGENT_ICON_PATH_STYLE_9: CSSProperties = { fill: 'var(--agent-kagent)' }
// Kagenti container-ship icon (official logo palette)
const AGENT_ICON_RECT_STYLE_2: CSSProperties = { fill: 'var(--agent-kagenti-violet)' }
const AGENT_ICON_RECT_STYLE_3: CSSProperties = { fill: 'var(--agent-kagenti-teal)' }
const AGENT_ICON_RECT_STYLE_4: CSSProperties = { fill: 'var(--agent-kagenti-amber)' }
const AGENT_ICON_RECT_STYLE_5: CSSProperties = { fill: 'var(--agent-kagenti-pink)' }
const AGENT_ICON_RECT_STYLE_6: CSSProperties = { fill: 'var(--agent-kagenti-green)' }
const AGENT_ICON_PATH_STYLE_10: CSSProperties = { fill: 'var(--agent-kagenti-hull)' }
const AGENT_ICON_PATH_STYLE_11: CSSProperties = { stroke: 'var(--agent-kagenti-wave)' }
// Kagenti ship deck (the RECT_STYLE_1 slot is taken by the cline icon)
const AGENT_ICON_RECT_STYLE_7: CSSProperties = { fill: 'var(--agent-kagenti-deck)' }
const AGENT_ICON_CIRCLE_STYLE_1: CSSProperties = { fill: 'var(--agent-raycast)' }


interface AgentIconProps {
  provider: AgentProvider | string
  className?: string
}

export function AgentIcon({ provider, className = 'w-5 h-5' }: AgentIconProps) {
  // Normalize agent name aliases to their canonical provider key so icons
  // are consistent whether callers pass the agent name or the provider key.
  const normalizedProvider: AgentProvider | string =
    provider === 'goose' ? 'block' :
    provider === 'copilot-cli' ? 'github-cli' :
    provider
  switch (normalizedProvider) {
    case 'anthropic':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Claude/Anthropic icon - stylized A */}
          <path d="M12.04 2L1 22h5.48l2.49-4.71h6.06L17.52 22H23L12.04 2zm-.09 5.65l2.67 5.05H9.28l2.67-5.05z" className="fill-yellow-600" />
        </svg>
      )
    case 'openai':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* OpenAI icon - simplified logo */}
          <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08-4.778 2.758a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" style={AGENT_ICON_PATH_STYLE_1} />
        </svg>
      )
    case 'openai-cli':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Codex - OpenAI logo with terminal indicator */}
          <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073z" style={AGENT_ICON_PATH_STYLE_1} />
          <circle cx="18" cy="6" r="4" className="fill-yellow-500" />
          <text x="18" y="8" textAnchor="middle" fill="white" fontSize="5" fontWeight="bold">&gt;</text>
        </svg>
      )
    case 'google':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Google/Gemini icon - simplified star */}
          <path d="M12 2L9.19 9.19L2 12l7.19 2.81L12 22l2.81-7.19L22 12l-7.19-2.81L12 2z" style={AGENT_ICON_PATH_STYLE_2} />
          <path d="M12 8l1.5 3.5L17 13l-3.5 1.5L12 18l-1.5-3.5L7 13l3.5-1.5L12 8z" style={AGENT_ICON_PATH_STYLE_3} />
        </svg>
      )
    case 'google-cli':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Gemini CLI - star with terminal */}
          <path d="M12 2L9.19 9.19L2 12l7.19 2.81L12 22l2.81-7.19L22 12l-7.19-2.81L12 2z" style={AGENT_ICON_PATH_STYLE_2} />
          <circle cx="18" cy="6" r="4" style={AGENT_ICON_PATH_STYLE_3} />
          <text x="18" y="8" textAnchor="middle" fill="white" fontSize="5" fontWeight="bold">&gt;</text>
        </svg>
      )
    case 'google-ag':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Antigravity - upward arrow with Google colors */}
          <path d="M12 2L9.19 9.19L2 12l7.19 2.81L12 22l2.81-7.19L22 12l-7.19-2.81L12 2z" style={AGENT_ICON_PATH_STYLE_4} />
          <path d="M12 7l2 5h-4l2-5z" fill="white" />
        </svg>
      )
    case 'github':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* GitHub Copilot icon */}
          <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" fill="currentColor" />
        </svg>
      )
    case 'anysphere':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Cursor icon - stylized cursor/pointer */}
          <path d="M5 3l14 9-6 2-4 8-4-19z" className="fill-blue-500" />
          <path d="M13 14l4-2-8-5 4 11 2-4h2z" className="fill-blue-400" />
        </svg>
      )
    case 'microsoft':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* VS Code icon - simplified */}
          <path d="M17.583 2L7.258 10.2L3 7.608V16.392l4.258-2.592L17.583 22 21 20.4V3.6L17.583 2zM17 17.2l-7-5.2 7-5.2v10.4z" style={AGENT_ICON_PATH_STYLE_5} />
        </svg>
      )
    case 'codeium':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Windsurf/Codeium icon - wave */}
          <path d="M2 12c2-4 5-6 8-6s4 2 6 2 4-2 6-2v4c-2 0-4 2-6 2s-4-2-6-2-6 2-8 6V12z" style={AGENT_ICON_PATH_STYLE_6} />
          <path d="M2 16c2-4 5-6 8-6s4 2 6 2 4-2 6-2v4c-2 0-4 2-6 2s-4-2-6-2-6 2-8 6V16z" style={AGENT_ICON_PATH_STYLE_6} opacity="0.5" />
        </svg>
      )
    case 'cline':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Cline icon - terminal with AI spark */}
          <rect x="2" y="4" width="20" height="16" rx="2" style={AGENT_ICON_RECT_STYLE_1} />
          <path d="M6 10l3 2-3 2" style={AGENT_ICON_PATH_STYLE_7} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M12 14 H18" style={AGENT_ICON_PATH_STYLE_7} strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'jetbrains':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* JetBrains icon - square with JB */}
          <rect x="2" y="2" width="20" height="20" rx="2" className="fill-black" />
          <text x="6" y="16" fill="white" fontSize="10" fontWeight="bold" fontFamily="sans-serif">JB</text>
        </svg>
      )
    case 'zed':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Zed icon - stylized Z */}
          <rect x="2" y="2" width="20" height="20" rx="4" className="fill-blue-500" />
          <path d="M7 8h10L7 16h10" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      )
    case 'continue':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Continue icon - play/forward symbol */}
          <circle cx="12" cy="12" r="10" className="fill-orange-500" />
          <path d="M9 8l8 4-8 4V8z" fill="white" />
        </svg>
      )
    case 'raycast':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Raycast icon - ray burst */}
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" style={AGENT_ICON_PATH_STYLE_8} strokeWidth="2.5" strokeLinecap="round" fill="none" />
          <circle cx="12" cy="12" r="3" style={AGENT_ICON_CIRCLE_STYLE_1} />
        </svg>
      )
    case 'open-webui':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Open WebUI icon - chat bubble with gear */}
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5A8.48 8.48 0 0 1 21 11v.5z" className="fill-purple-500" />
          <circle cx="12" cy="11" r="2" fill="white" />
        </svg>
      )
    case 'openrouter':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {/* OpenRouter icon - stylized router / fan-out (multiple model destinations) */}
          <circle cx="4" cy="12" r="2" className="fill-sky-500 stroke-sky-500" />
          <circle cx="20" cy="5" r="2" className="fill-sky-400 stroke-sky-400" />
          <circle cx="20" cy="12" r="2" className="fill-sky-400 stroke-sky-400" />
          <circle cx="20" cy="19" r="2" className="fill-sky-400 stroke-sky-400" />
          <path d="M6 12 L18 5" className="stroke-sky-500" />
          <path d="M6 12 L18 12" className="stroke-sky-500" />
          <path d="M6 12 L18 19" className="stroke-sky-500" />
        </svg>
      )
    case 'groq':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {/* Groq icon - lightning bolt (ultra-low-latency LPU inference) */}
          <path d="M13 2 L4 14 L11 14 L10 22 L20 9 L13 9 Z" className="fill-orange-500 stroke-orange-500" />
        </svg>
      )
    case 'bob':
      return (
        <svg className={className} viewBox="0 0 100 100" fill="none">
          {/* Bob icon - robot with hard hat and code brackets */}
          {/* Hard hat */}
          <ellipse cx="50" cy="22" rx="32" ry="18" className="fill-blue-600" />
          <rect x="18" y="20" width="64" height="8" rx="2" className="fill-blue-800" />
          {/* Robot head/body */}
          <rect x="20" y="28" width="60" height="55" rx="12" className="fill-gray-50 stroke-gray-200" strokeWidth="2" />
          {/* Eyes */}
          <circle cx="38" cy="48" r="8" className="fill-gray-800" />
          <circle cx="62" cy="48" r="8" className="fill-blue-600" />
          <circle cx="40" cy="46" r="2" fill="white" />
          <circle cx="64" cy="46" r="2" fill="white" />
          {/* Code brackets </> */}
          <path d="M35 62 L25 70 L35 78" className="stroke-blue-600" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M65 62 L75 70 L65 78" className="stroke-blue-600" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M45 60 L55 80" className="stroke-blue-600" strokeWidth="4" strokeLinecap="round" fill="none" />
          {/* Side panels (ears) */}
          <rect x="8" y="40" width="12" height="20" rx="3" className="fill-gray-400" />
          <rect x="80" y="40" width="12" height="20" rx="3" className="fill-gray-400" />
          {/* Hands at bottom */}
          <path d="M25 83 L25 92 Q25 96 29 96 L38 96" className="stroke-gray-400" strokeWidth="6" strokeLinecap="round" fill="none" />
          <path d="M75 83 L75 92 Q75 96 71 96 L62 96" className="stroke-gray-400" strokeWidth="6" strokeLinecap="round" fill="none" />
        </svg>
      )
    case 'anthropic-local':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Claude Code local icon - A with terminal prompt */}
          <path d="M12.04 2L1 22h5.48l2.49-4.71h6.06L17.52 22H23L12.04 2zm-.09 5.65l2.67 5.05H9.28l2.67-5.05z" className="fill-yellow-600" />
          <circle cx="18" cy="6" r="4" className="fill-green-500" />
        </svg>
      )
    case 'block':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* Goose (Block) - goose silhouette with terminal indicator */}
          <path d="M8 3c-1 0-2 1-2 2v1c0 1 .5 2 1.5 2.5L6 10c-2 1-3 3-3 5v3c0 1 1 2 2 2h2l1-3h4l1 3h2c1 0 2-1 2-2v-3c0-2-1-4-3-5l-1.5-1.5C13.5 8 14 7 14 6V5c0-1-1-2-2-2H8z" className="fill-gray-700 dark:fill-gray-300" />
          <circle cx="10" cy="5.5" r="0.8" fill="white" />
          <circle cx="18" cy="6" r="4" className="fill-emerald-500" />
          <text x="18" y="8" textAnchor="middle" fill="white" fontSize="5" fontWeight="bold">&gt;</text>
        </svg>
      )
    case 'github-cli':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor">
          {/* GitHub Copilot CLI - GitHub logo with terminal indicator */}
          <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" fill="currentColor" />
          <circle cx="18" cy="6" r="4" className="fill-blue-500" />
          <text x="18" y="8" textAnchor="middle" fill="white" fontSize="5" fontWeight="bold">&gt;</text>
        </svg>
      )
    case 'kagent':
      return (
        <svg className={className} viewBox="0 0 123 93" fill="none">
          {/* Kagent official icon - geometric K mark, brand purple via --agent-kagent */}
          <path d="M91.609 46.098H76.333V61.472H91.609V46.098Z" style={AGENT_ICON_PATH_STYLE_9}/>
          <path d="M61.081 46.098H45.805V61.472H61.081V46.098Z" style={AGENT_ICON_PATH_STYLE_9}/>
          <path d="M106.861 15.374L91.585 0H76.333H61.057H45.805H30.528V15.374H15.276V30.724H0V46.098V61.448L15.276 76.822L30.528 92.172H45.805H61.057H76.333H91.585H106.861V76.822H91.585H76.333H61.057H45.805H30.528V61.448V46.098V30.724H45.805H61.057H76.333H91.585H106.861V46.098V61.448V76.822H122.113V61.448V46.098V30.724L106.861 15.374Z" style={AGENT_ICON_PATH_STYLE_9}/>
        </svg>
      )
    case 'kagenti':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* Kagenti icon - container ship on water (from official logo) */}
          <rect x="0" y="0" width="24" height="24" rx="5" className="fill-gray-800 dark:fill-gray-900" />
          <rect x="4" y="8" width="16" height="6" rx="1" style={AGENT_ICON_RECT_STYLE_7} />
          {/* Containers on deck */}
          <rect x="5" y="5" width="4" height="3" rx="0.5" style={AGENT_ICON_RECT_STYLE_2} />
          <rect x="10" y="5" width="4" height="3" rx="0.5" style={AGENT_ICON_RECT_STYLE_3} />
          <rect x="15" y="5" width="4" height="3" rx="0.5" style={AGENT_ICON_RECT_STYLE_4} />
          <rect x="7" y="2.5" width="4" height="2.5" rx="0.5" style={AGENT_ICON_RECT_STYLE_5} />
          <rect x="12" y="2.5" width="4" height="2.5" rx="0.5" style={AGENT_ICON_RECT_STYLE_6} />
          {/* Hull bottom */}
          <path d="M3 14l2 3h14l2-3H3z" style={AGENT_ICON_PATH_STYLE_10} />
          {/* Water waves */}
          <path d="M1 19c2-1 4-1 6 0s4 1 6 0 4-1 6 0 4 1 5 0" style={AGENT_ICON_PATH_STYLE_11} strokeWidth="1.5" strokeLinecap="round" fill="none" />
          <path d="M1 21.5c2-1 4-1 6 0s4 1 6 0 4-1 6 0 4 1 5 0" style={AGENT_ICON_PATH_STYLE_11} strokeWidth="1" strokeLinecap="round" fill="none" opacity="0.5" />
        </svg>
      )
    case 'ollama':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* Ollama - stylized llama silhouette */}
          <path d="M7 4c-0.5 1 0 3 1 4v3c-2 1-3 3-3 6v5h4v-4c0-1 0.5-2 1.5-2h3c1 0 1.5 1 1.5 2v4h4v-5c0-3-1-5-3-6V8c1-1 1.5-3 1-4" className="fill-slate-600 dark:fill-slate-300" />
          <circle cx="9" cy="7" r="0.8" fill="white" />
          <circle cx="15" cy="7" r="0.8" fill="white" />
        </svg>
      )
    case 'llamacpp':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* llama.cpp - llama head in a code bracket background */}
          <circle cx="12" cy="12" r="10" className="fill-amber-100 dark:fill-amber-950" />
          <path d="M9 7c0 1 0 2 0.5 3H8l0.5 5h7L16 10h-1.5c0.5-1 0.5-2 0.5-3" className="fill-amber-600" />
          <circle cx="10" cy="9" r="0.7" className="fill-gray-900 dark:fill-gray-100" />
          <circle cx="14" cy="9" r="0.7" className="fill-gray-900 dark:fill-gray-100" />
          <path d="M4 16 L2 19 L4 22" className="stroke-amber-700" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M20 16 L22 19 L20 22" className="stroke-amber-700" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      )
    case 'localai':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* LocalAI - server rack with AI spark */}
          <rect x="3" y="4" width="18" height="16" rx="2" className="fill-emerald-600" />
          <rect x="5" y="6" width="14" height="3" rx="0.5" className="fill-emerald-800" />
          <rect x="5" y="11" width="14" height="3" rx="0.5" className="fill-emerald-800" />
          <rect x="5" y="16" width="14" height="2" rx="0.5" className="fill-emerald-800" />
          <circle cx="7" cy="7.5" r="0.6" className="fill-emerald-300" />
          <circle cx="9" cy="7.5" r="0.6" className="fill-emerald-300" />
          <circle cx="7" cy="12.5" r="0.6" className="fill-emerald-300" />
          <circle cx="9" cy="12.5" r="0.6" className="fill-emerald-300" />
          <path d="M17 2 L17.8 3.7 L19.5 4.5 L17.8 5.3 L17 7 L16.2 5.3 L14.5 4.5 L16.2 3.7 Z" className="fill-yellow-400" />
        </svg>
      )
    case 'vllm':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* vLLM - stylized vL with GPU dot */}
          <rect x="0" y="0" width="24" height="24" rx="5" className="fill-purple-600" />
          <path d="M4 6 L8 16 L10 16 L6 6 Z" className="fill-white" />
          <path d="M11 6 L11 17 L19 17 L19 15 L13 15 L13 6 Z" className="fill-white" />
          <circle cx="20" cy="6" r="2.5" className="fill-yellow-300" />
        </svg>
      )
    case 'lm-studio':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* LM Studio - monitor with LM text */}
          <rect x="2" y="3" width="20" height="14" rx="2" className="fill-blue-700" />
          <rect x="4" y="5" width="16" height="10" rx="1" className="fill-blue-950" />
          <text x="12" y="13" textAnchor="middle" className="fill-blue-200" fontSize="7" fontWeight="bold" fontFamily="sans-serif">LM</text>
          <rect x="9" y="17" width="6" height="3" className="fill-blue-700" />
          <rect x="6" y="20" width="12" height="1.5" rx="0.5" className="fill-blue-700" />
        </svg>
      )
    case 'rhaiis':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* Red Hat AI Inference Server - red hat with AI spark */}
          <path d="M3 14 C3 14 5 8 12 8 C19 8 21 14 21 14 L21 17 L3 17 Z" className="fill-red-600" />
          <path d="M3 17 L21 17 L21 19 L3 19 Z" className="fill-red-800" />
          <rect x="9" y="4" width="6" height="5" rx="1" className="fill-red-700" />
          <circle cx="18" cy="5" r="3" className="fill-yellow-300" />
          <text x="18" y="7" textAnchor="middle" className="fill-red-900" fontSize="4" fontWeight="bold">AI</text>
        </svg>
      )
    case 'ramalama':
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
          {/* RamaLama - llama silhouette inside an OCI shipping container */}
          <rect x="2" y="6" width="20" height="14" rx="2" className="fill-orange-600" />
          <rect x="2" y="6" width="20" height="2" className="fill-orange-800" />
          <rect x="2" y="18" width="20" height="2" className="fill-orange-800" />
          <path d="M8 10c0 1 0 2 0.5 3H7l0.5 4h9L17 13h-1.5c0.5-1 0.5-2 0.5-3" className="fill-orange-100" />
          <circle cx="9.5" cy="11.5" r="0.6" className="fill-gray-900" />
          <circle cx="14.5" cy="11.5" r="0.6" className="fill-gray-900" />
        </svg>
      )
    default:
      // Generic AI/robot icon
      return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="8" width="18" height="12" rx="2" />
          <circle cx="9" cy="14" r="2" />
          <circle cx="15" cy="14" r="2" />
          <path d="M9 4h6" />
          <path d="M12 4v4" />
        </svg>
      )
  }
}

// Export a component to show the agent name with icon
interface AgentBadgeProps {
  provider: AgentProvider | string
  name: string
  className?: string
}

export function AgentBadge({ provider, name, className = '' }: AgentBadgeProps) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium bg-gray-100 dark:bg-secondary text-gray-700 dark:text-foreground ${className}`}>
      <AgentIcon provider={provider} className="w-3.5 h-3.5" />
      {name}
    </span>
  )
}
