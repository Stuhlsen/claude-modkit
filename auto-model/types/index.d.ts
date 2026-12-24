export type Model = 'haiku' | 'sonnet' | 'opus' | 'fable'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** What this chat is on; lives in $.state, so a /clear starts it over. */
export type Chat = {
  /** The model the chat was put on; null: the app's own. */
  model: Model | null
  /** Whether the chat's first pick is made; from then on it moves up when needed and down only where that is cheap. */
  isSettled: boolean
  /** The effort for the running prompt; null: the app's own. */
  effort: Effort | null
  reason: string
  prompts: number
  /** The app's own model and effort as last seen: a change is the person's pick. */
  appModel: string
  appEffort: string
  /** The person set the effort in the app: the mod leaves it alone in this chat. */
  isEffortByHand: boolean
  suggestion: Model | null
  isJudging: boolean
  /** The person picked the model themself in this chat: the mod only suggests. */
  isModelByHand?: boolean
  /** The conversation was just compacted: the next request reads it anew on any model. */
  isCompacted?: boolean
  /** When the last turn ended: long after it, the prompt cache is gone. */
  lastTurn?: number
  /** What the running prompt would be enough with, should a compaction come up during it. */
  enough?: Model | null
}

/** One pick as the transcript shows it. */
export type Shown = {
  id: string
  /** The transcript row it belongs to: a message's id, a subagent's call; '' until known. */
  row: string
  /** The reply's fingerprint, for a message without text: the app draws nothing of ours on that one. */
  reply: string
  kind: 'chat' | 'subagent'
  text: string
  model: string
  effort: string
  change: 'first' | 'model' | 'up' | 'down' | 'same' | 'subagent' | 'outage'
}
/** One chat of the history pane. */
export type PastChat = { chat: string; title: string; time: number; hidden: number; bars: { model: string; effort: string; isSubagent: boolean }[] }

declare module 'claude-code' {
  interface PluginState {
    'auto-model': { chat: Shaped<Chat>; isOn: boolean; shown: Shaped<Shown[]>; past: Shaped<PastChat[]> }
  }
}
