import { describe, expect, it } from 'vitest';
import { decideQuit, quitDialogText } from '../../electron/quit-guard.js';

describe('decideQuit', () => {
  it('quits at once in planning, asking nothing', () => {
    expect(decideQuit(false, null)).toBe('QUIT');
  });

  it('asks first while a session runs @check-11', () => {
    expect(decideQuit(true, null)).toBe('ASK');
  });

  it('does nothing when the GM cancels', () => {
    expect(decideQuit(true, 'cancel')).toBe('STAY');
  });

  it('ends the session, then quits, when the GM confirms', () => {
    expect(decideQuit(true, 'confirm')).toBe('END_SESSION_THEN_QUIT');
  });

  it('ignores an answer given in planning: nothing was asked', () => {
    expect(decideQuit(false, 'cancel')).toBe('QUIT');
  });
});

describe('quitDialogText', () => {
  it('speaks Italian to an Italian system and English to every other', () => {
    expect(quitDialogText('it-IT').confirm).toBe('Termina ed esci');
    expect(quitDialogText('en-US').confirm).toBe('End session and quit');
    expect(quitDialogText('fr').confirm).toBe('End session and quit');
  });

  it('has every line in both languages, with Cancel as the safe choice', () => {
    for (const language of ['en', 'it']) {
      const text = quitDialogText(language);
      for (const line of Object.values(text)) expect(line.trim().length).toBeGreaterThan(0);
    }
    expect(quitDialogText('en').cancel).toBe('Keep playing');
    expect(quitDialogText('it').cancel).toBe('Continua a giocare');
  });
});
