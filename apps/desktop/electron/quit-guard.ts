/** What the GM answered when asked whether to quit during a session. */
export type QuitAnswer = 'confirm' | 'cancel';

export type QuitDecision =
  /** Nothing to protect: quit now. */
  | 'QUIT'
  /** A session runs and the GM has not been asked yet. */
  | 'ASK'
  /** The GM cancelled: nothing happens. */
  | 'STAY'
  /** The GM confirmed: end the session cleanly (devices are told), then quit. */
  | 'END_SESSION_THEN_QUIT';

/**
 * Closing the window or quitting the app drops the table if a session runs (release 0.6, E16-US06): so it asks first.
 * In planning nothing is at stake and it asks nothing.
 */
export function decideQuit(sessionRunning: boolean, answer: QuitAnswer | null): QuitDecision {
  if (!sessionRunning) return 'QUIT';
  if (answer === null) return 'ASK';
  return answer === 'confirm' ? 'END_SESSION_THEN_QUIT' : 'STAY';
}

export interface QuitDialogText {
  message: string;
  detail: string;
  confirm: string;
  cancel: string;
}

const TEXT: Record<'en' | 'it', QuitDialogText> = {
  en: {
    message: 'A session is running.',
    detail:
      'Quitting ends it: the phones, tablet and TV will lose the table. End the session and quit?',
    confirm: 'End session and quit',
    cancel: 'Keep playing',
  },
  it: {
    message: 'Una sessione è in corso.',
    detail:
      'Uscire la termina: telefoni, tablet e TV perdono il tavolo. Terminare la sessione e uscire?',
    confirm: 'Termina ed esci',
    cancel: 'Continua a giocare',
  },
};

/** The dialog's words in the system's language (the main process has no catalog): Italian, else English. */
export function quitDialogText(systemLocale: string): QuitDialogText {
  return systemLocale.toLowerCase().startsWith('it') ? TEXT.it : TEXT.en;
}
