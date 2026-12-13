import { describe, expect, it } from 'vitest';
import { extractParenthesesHints, parseImportText } from '../utils/textParser';
import { validateWrittenAnswer } from '../utils/answerValidator';
import { detectLanguage } from '../utils/speech';
import {
  buildProfileBackup,
  buildProfileBackupAsync,
  calculateStreak,
  createDefaultProfile,
  decodeSetFromSharePayload,
  encodeSetForShare,
  getLocalDateKey,
  parseImportedJson,
  parseImportedProfileOrSets,
  updateCardMemoryRecord,
} from '../utils/storage';
import { assembleQrChunks, buildMultiQrFrames, parseQrChunkFrame } from '../utils/qrTransfer';
import {
  createPasswordVerifier,
  decryptJsonWithKey,
  deriveProfileKey,
  encryptJsonWithKey,
  generateSaltBase64,
  verifyPasswordKey,
} from '../utils/crypto';
import {
  createStudySession,
  DEFAULT_STUDY_OPTIONS,
  getSessionStats,
  startNextRound,
  submitQuestionAnswer,
} from '../engine/learnEngine';
import { FlashcardSet, StudyOptions } from '../types';

const mockSet: FlashcardSet = {
  id: 'test-set',
  title: 'Test Set',
  description: 'Test',
  createdAt: 1,
  updatedAt: 1,
  cards: [
    { id: '1', term: 'resilient (przymiotnik)', definition: 'odporny; elastyczny', starred: true },
    { id: '2', term: 'scarce', definition: 'rzadki', starred: false },
    { id: '3', term: 'inevitable', definition: 'nieunikniony', starred: true },
    { id: '4', term: 'coherent', definition: 'spójny', starred: false },
    { id: '5', term: 'ubiquitous', definition: 'wszechobecny', starred: false },
    { id: '6', term: 'to foster', definition: 'wspierać', starred: false },
    { id: '7', term: 'breakthrough', definition: 'przełom', starred: false },
    { id: '8', term: 'ambiguous', definition: 'dwuznaczny', starred: false },
  ],
};

describe('textParser', () => {
  it('extracts parenthetical hints cleanly', () => {
    const res = extractParenthesesHints('resilient (przymiotnik)');
    expect(res.cleanText).toBe('resilient');
    expect(res.hints).toEqual(['przymiotnik']);
  });

  it('parses tab-separated import text', () => {
    const raw = 'dog (rzeczownik)\tpies\ncat\tkot';
    const parsed = parseImportText(raw, '\t', '\n');
    expect(parsed).toEqual([
      { term: 'dog (rzeczownik)', definition: 'pies' },
      { term: 'cat', definition: 'kot' },
    ]);
  });
});

describe('answerValidator & multiplicity', () => {
  it('strict mode ignores case, punctuation, and parentheses', () => {
    expect(validateWrittenAnswer('RESILIENT!', 'resilient (przymiotnik)', 'strict').isCorrect).toBe(true);
    expect(validateWrittenAnswer('resilent', 'resilient (przymiotnik)', 'strict').isCorrect).toBe(false);
  });

  it('moderate mode ignores diacritics and tolerates minor typos', () => {
    expect(validateWrittenAnswer('spojny', 'spójny', 'moderate').isCorrect).toBe(true);
    expect(validateWrittenAnswer('nieuniknony', 'nieunikniony', 'moderate').isCorrect).toBe(true);
    expect(validateWrittenAnswer('zupełnie inne', 'nieunikniony', 'moderate').isCorrect).toBe(false);
  });

  it('respects multipleMeanings toggle', () => {
    expect(validateWrittenAnswer('odporny', 'odporny; elastyczny', 'strict', true).isCorrect).toBe(true);
    expect(validateWrittenAnswer('odporny', 'odporny; elastyczny', 'strict', false).isCorrect).toBe(false);
    expect(validateWrittenAnswer('odporny elastyczny', 'odporny; elastyczny', 'strict', false).isCorrect).toBe(true);
  });
});

describe('learnEngine', () => {
  it('respects custom taskOrder progression', () => {
    const opts: StudyOptions = {
      ...DEFAULT_STUDY_OPTIONS,
      roundSize: 7,
      shuffle: false,
      enabledTasks: { choice: true, written: true, flashcard: true },
      taskOrder: ['flashcard', 'written', 'choice'],
      randomTaskOrder: false,
    };

    let session = createStudySession(mockSet, opts, 'learn');
    expect(session.queue[0].type).toBe('flashcard');

    for (let i = 0; i < 7; i++) {
      session = submitQuestionAnswer(session, mockSet, opts, true);
    }
    expect(session.phase).toBe('round_summary');

    session = startNextRound(session, mockSet, opts);
    // Level 1 cards in Round 2 should use taskOrder[1] -> 'written'
    const level1Question = session.queue.find((q) => session.progressMap[q.card.id]?.level === 1);
    expect(level1Question?.type).toBe('written');
  });

  it('solves the 150-card 0% pacing issue by graduating level-1 cards starting in Round 2', () => {
    const largeSet: FlashcardSet = {
      ...mockSet,
      cards: Array.from({ length: 150 }, (_, idx) => ({
        id: `c-${idx}`,
        term: `term-${idx}`,
        definition: `def-${idx}`,
        starred: false,
      })),
    };
    const opts: StudyOptions = {
      ...DEFAULT_STUDY_OPTIONS,
      roundSize: 7,
      shuffle: false,
      includeProblemReinforcement: false,
    };

    let session = createStudySession(largeSet, opts, 'learn');
    for (let i = 0; i < 7; i++) {
      session = submitQuestionAnswer(session, largeSet, opts, true);
    }
    expect(getSessionStats(session).mastered).toBe(0);
    expect(getSessionStats(session).familiar).toBe(7);

    // Round 2 should graduate level-1 cards to mastered instead of staying at 0%
    session = startNextRound(session, largeSet, opts);
    for (let i = 0; i < session.queue.length; i++) {
      session = submitQuestionAnswer(session, largeSet, opts, true);
    }
    expect(getSessionStats(session).mastered).toBeGreaterThan(0);
  });

  it('resets card level to 0 and re-queues on mistake', () => {
    const opts: StudyOptions = {
      ...DEFAULT_STUDY_OPTIONS,
      roundSize: 8,
      shuffle: false,
      includeProblemReinforcement: false,
    };
    let session = createStudySession(mockSet, opts, 'learn');
    const firstCardId = session.queue[0].card.id;

    for (let i = 0; i < 8; i++) {
      session = submitQuestionAnswer(session, mockSet, opts, true);
    }
    expect(session.progressMap[firstCardId].level).toBe(1);

    session = startNextRound(session, mockSet, opts);
    const targetIdx = session.queue.findIndex((q) => q.card.id === firstCardId);
    expect(targetIdx).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < targetIdx; i++) {
      session = submitQuestionAnswer(session, mockSet, opts, true);
    }

    const lenBeforeMistake = session.queue.length;
    session = submitQuestionAnswer(session, mockSet, opts, false);

    expect(session.progressMap[firstCardId].level).toBe(0);
    expect(session.progressMap[firstCardId].mistakes).toBe(1);
    expect(session.queue.length).toBe(lenBeforeMistake + 1);
  });

  it('filters only starred cards when starredOnly is enabled', () => {
    const opts: StudyOptions = {
      ...DEFAULT_STUDY_OPTIONS,
      starredOnly: true,
    };
    const session = createStudySession(mockSet, opts, 'learn');
    expect(session.activeCardIds).toEqual(['1', '3']);
    expect(session.queue.length).toBe(2);
  });
});

describe('speech, SRS memory & JSON import', () => {
  it('respects explicit language hint and auto-detects multiple languages', () => {
    expect(detectLanguage('hello', 'de-DE')).toBe('de-DE');
    expect(detectLanguage('zażółć gęślą jaźń', 'auto')).toBe('pl-PL');
    expect(detectLanguage('Straße')).toBe('de-DE');
    expect(detectLanguage('español')).toBe('es-ES');
    expect(detectLanguage('français')).toBe('fr-FR');
    expect(detectLanguage('こんにちは')).toBe('ja-JP');
    expect(detectLanguage('안녕하세요')).toBe('ko-KR');
  });

  it('tracks lapses and SRS intervals across sessions', () => {
    const r1 = updateCardMemoryRecord(undefined, 's1', 'c1', true, 1000);
    expect(r1.streak).toBe(1);
    expect(r1.intervalDays).toBe(1);

    const r2 = updateCardMemoryRecord(r1, 's1', 'c1', false, 2000);
    expect(r2.lapses).toBe(1);
    expect(r2.streak).toBe(0);
    expect(r2.intervalDays).toBe(0);
  });

  it('parses Quizy JSON export format', () => {
    const json = JSON.stringify({
      format: 'quizy-export-v1',
      sets: [{ title: 'JSON Set', cards: [{ term: 'a', definition: 'b' }] }],
    });
    const imported = parseImportedJson(json);
    expect(imported.length).toBe(1);
    expect(imported[0].title).toBe('JSON Set');
    expect(imported[0].cards[0].term).toBe('a');
  });

  it('round-trips shared set payload for QR / Wi-Fi link sharing', () => {
    const encoded = encodeSetForShare(mockSet);
    const decoded = decodeSetFromSharePayload(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.title).toBe(mockSet.title);
    expect(decoded?.cards.length).toBe(mockSet.cards.length);
    expect(decoded?.cards[0].term).toBe(mockSet.cards[0].term);
    expect(decoded?.cards[0].starred).toBe(true);
  });

  it('calculates daily goal streak accurately', () => {
    const today = new Date('2026-12-13T12:00:00');
    const y1 = new Date('2026-12-12T12:00:00');
    const y2 = new Date('2026-12-11T12:00:00');
    const activity = {
      [getLocalDateKey(today)]: 15,
      [getLocalDateKey(y1)]: 20,
      [getLocalDateKey(y2)]: 16,
    };
    expect(calculateStreak(activity, 15, today)).toBe(3);
    expect(calculateStreak(activity, 25, today)).toBe(0);
  });

  it('encrypts and decrypts profile sets with AES-GCM password key', async () => {
    const salt = generateSaltBase64();
    const key = await deriveProfileKey('tajneHaslo123', salt);
    const wrongKey = await deriveProfileKey('zleHaslo', salt);

    const verifier = await createPasswordVerifier(key);
    expect(await verifyPasswordKey(verifier, key)).toBe(true);
    expect(await verifyPasswordKey(verifier, wrongKey)).toBe(false);

    const encrypted = await encryptJsonWithKey([mockSet], key);
    const decrypted = await decryptJsonWithKey<FlashcardSet[]>(encrypted, key);
    expect(decrypted[0].title).toBe(mockSet.title);
    expect(decrypted[0].cards.length).toBe(mockSet.cards.length);
  });

  it('exports and imports a full profile JSON bundle', () => {
    const profile = createDefaultProfile('Kuba');
    const backup = buildProfileBackup(profile, [mockSet], DEFAULT_STUDY_OPTIONS, {});
    const parsed = parseImportedProfileOrSets(JSON.stringify(backup));
    expect(parsed.kind).toBe('profile');
    if (parsed.kind === 'profile') {
      expect(parsed.backup.profile.name).toBe('Kuba');
      expect(parsed.backup.sets?.[0].title).toBe(mockSet.title);
    }
  });

  it('exports and decrypts an encrypted profile JSON backup', async () => {
    const salt = generateSaltBase64();
    const key = await deriveProfileKey('pass123', salt);
    const verifier = await createPasswordVerifier(key);
    const profile = {
      ...createDefaultProfile('EncryptedUser'),
      hasPassword: true,
      passwordSalt: salt,
      passwordVerifier: verifier,
    };

    const backup = await buildProfileBackupAsync(profile, [mockSet], DEFAULT_STUDY_OPTIONS, {}, key);
    expect(backup.encrypted).toBe(true);
    expect(backup.encryptedPayload).toBeTruthy();

    const parsed = parseImportedProfileOrSets(JSON.stringify(backup));
    expect(parsed.kind).toBe('profile');
    if (parsed.kind === 'profile' && parsed.backup.encryptedPayload) {
      const dec = await decryptJsonWithKey<{ sets: FlashcardSet[] }>(parsed.backup.encryptedPayload, key);
      expect(dec.sets[0].title).toBe(mockSet.title);
    }
  });

  it('splits and reassembles large sets across multi-part QR frames', () => {
    const frames = buildMultiQrFrames(mockSet, 120);
    expect(frames.length).toBeGreaterThan(1);

    const map = new Map<number, string>();
    let total = 0;
    for (const f of frames) {
      const parsed = parseQrChunkFrame(f);
      expect(parsed).not.toBeNull();
      if (parsed) {
        total = parsed.total;
        map.set(parsed.index, parsed.data);
      }
    }

    const restored = assembleQrChunks(map, total);
    expect(restored).not.toBeNull();
    expect(restored?.title).toBe(mockSet.title);
    expect(restored?.cards.length).toBe(mockSet.cards.length);
  });
});
