// Direct messages between agents: what the map keeps of one, and for how long.
import type { AgentNode, Message } from '../types'

/** An arrow shows this long after its message. */
export const SHOW_FOR = 10_000
/** A preview held open by the pointer may outlive its arrow, up to here. */
export const KEEP_FOR = 30_000
export const EXCERPT = 220
/** Newest routes kept; more would be a tangle nobody could read. */
export const MAX_ROUTES = 12

const SECRET = new RegExp(
  [
    '-----BEGIN [^-]*PRIVATE KEY',
    // Tokens by their makers' prefixes. Where a prefix is also an ordinary
    // word's start (`sk-learn`, `npm_config`), only with a digit in it.
    '\\bbearer\\s+(?=[\\w+/=.~-]*\\d)[\\w+/=.~-]{8,}',
    '(?<![\\w-])(?:sk-(?:ant|proj)-|(?:sk|pk|rk)_(?:live|test)_)\\w',
    '(?<![\\w-])(?:sk|pk|rk)[-_](?=[\\w-]*\\d)[\\w-]{8,}',
    '\\b(?:hf|npm)_(?=\\w*\\d)\\w{8,}',
    '\\b(?:gh[pousr]_|github_pat_|glpat-|xox[a-z]-|xapp-|lin_api_)\\w',
    '\\b(?:AKIA|ASIA)[A-Z0-9]{16}\\b',
    '\\bAIza[\\w-]{20,}',
    // A JSON web token, and a login inside a URL.
    '(?<![\\w-])eyJ[\\w-]{8,}\\.',
    '\\w://[^\\s/:@]*:[^\\s/@]+@',
    // Hashes and reversible secrets as network and Unix configs write them.
    '\\$(?:[1569]|2[aby]|y)\\$\\S',
    // "password: x", "**Token**: x", "API_KEY=x", "passwords are x".
    '(?:token|passw(?:or)?d|passwd|pwd|passphrase|passcode|secret|credential|community|(?:api|access|private|secret|account|shared|encryption)[\\s_-]?key|authorization|cookie)s?["\'`*_]*\\s*(?:[:=]|\\b(?:is|are)\\b)',
    '(?:\\b|_)pass["\'`*]*\\s*[:=]',
    // "the password for admin is x", "password 7 0822", "password hunter2".
    '\\bpassw(?:or)?ds? for \\S+ (?:is|are)\\b',
    '\\b(?:password|passphrase|secret|key) (?:[05789] |(?=\\S*\\d)(?=\\S*[a-z])\\S{6,})',
    // Command flags, and the network configs' own spellings.
    '--?(?:password|passwd|pass|token|secret|api-key)[ =]\\S',
    '\\bsshpass\\s+-p',
    '\\bcurl\\b[^\\n]{0,200}\\s(?:-u|--user)[ =]?\\S+:\\S',
    '\\bsnmp\\S*\\s+community\\s+\\S',
    '\\b(?:tacacs|radius)(?:-server|\\+)?\\s+(?:host\\s+\\S+\\s+)?(?:key|secret)\\s+\\S',
    '\\bpre-shared-key\\s+(?:ascii-text|hexadecimal|local|remote|\\S*\\d)',
  ].join('|'),
  'i',
)

/** One line of at most EXCERPT characters, or a notice where the text may hold a secret. */
export function excerpt(text: string): string {
  // Invisible characters go first: one inside a word would hide it from the filter.
  const plain = text.replace(/[\p{Cf}\p{Cs}\ufffe\uffff]/gu, c => (c === '\u200d' ? c : ''))
  // Judged whole, before the cut: a secret past the cut still marks its text.
  if (SECRET.test(plain.replace(/\u200d/g, ''))) return 'Hidden · possible credential'
  const clean = plain.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
  const chars = Array.from(clean)
  return chars.length > EXCERPT ? `${chars.slice(0, EXCERPT - 1).join('').trimEnd()}…` : clean
}

/** What an agent is called on an arrow: its own name, else the task it was given. */
export const labelOf = (a: AgentNode) => a.name ?? (a.detail || a.title)

/**
 * The agent a SendMessage recipient names, `main` for the main conversation;
 * null when it is none of this session's, or could be more than one.
 */
export function recipient(to: string, agents: Record<string, AgentNode>): string | null {
  if (to === 'main') return 'main'
  if (Object.hasOwn(agents, to)) return to
  const named = Object.values(agents).filter(a => a.address === to || a.address?.split('@')[0] === to || a.name === to)
  if (named.length === 1) return named[0]!.id
  // What a teammate calls the main conversation.
  if (!named.length && to.split('@')[0] === 'team-lead') return 'main'
  const live = named.filter(a => a.status === 'running' || a.status === 'idle')
  return live.length === 1 ? live[0]!.id : null
}

/** Add a message: the newest of its route, beside the routes still showing. */
export function addMessage(all: Message[], m: Message): Message[] {
  return [
    ...all.filter(o => m.time - o.time < SHOW_FOR && !(o.from === m.from && o.to === m.to)),
    m,
  ].slice(-MAX_ROUTES)
}

/** Mark messages past their time, then drop them; returns `all` when nothing moved. */
export function ageMessages(all: Message[], now: number): Message[] {
  const next = all
    .filter(m => now - m.time < KEEP_FOR)
    .map(m => (!m.expired && now - m.time >= SHOW_FOR ? { ...m, expired: true as const } : m))
  return next.length === all.length && next.every((m, i) => m === all[i]) ? all : next
}
