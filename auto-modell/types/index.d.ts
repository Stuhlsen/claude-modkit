export type Modell = 'haiku' | 'sonnet' | 'opus' | 'fable'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** What this chat is on; lives in $.state, so a /clear starts it over. */
export type Chat = {
  /** The model the chat was put on; null: the app's own. */
  modell: Modell | null
  /** Whether the chat's model is settled (it is picked once, then only suggested). */
  istEntschieden: boolean
  /** The effort for the running prompt; null: the app's own. */
  effort: Effort | null
  grund: string
  prompts: number
  /** The app's own model and effort as last seen: a change is the person's pick. */
  appModell: string
  appEffort: string
  /** The person set the effort in the app: the mod leaves it alone in this chat. */
  istEffortVonHand: boolean
  vorschlag: Modell | null
  prueft: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'auto-modell': { chat: Shaped<Chat>; istAn: boolean }
  }
}
