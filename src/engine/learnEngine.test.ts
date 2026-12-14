import { describe, expect, it } from 'vitest';
import { extractParenthesesHints, parseImportText, splitMeanings } from '../utils/textParser';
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
import QRCode from 'qrcode';
import {
  assembleQrChunks,
  assembleTextChunks,
  buildMultiQrFrames,
  buildMultiQrTextFrames,
  decodeBase44,
  encodeBase44,
  parseMultiQrTextFrame,
  parseQrChunkFrame,
} from '../utils/qrTransfer';
import {
  compactSdp,
  decodeSdpToken,
  encodeSdpToken,
  expandSdp,
  isWebRtcAnswerToken,
  isWebRtcOfferToken,
  isWebRtcSyncOfferToken,
} from '../utils/webrtcShare';
import { buildSyncBundle, mergeSyncBundle, parseSyncJson } from '../utils/sync';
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

  it('handles quoted CSV fields and multi-meaning fallback ordering on import', () => {
    const csv = '"resilient (adj)","odporny, elastyczny"\n"to foster","wspierać; pielęgnować"';
    expect(parseImportText(csv, ',', '\n')).toEqual([
      { term: 'resilient (adj)', definition: 'odporny, elastyczny' },
      { term: 'to foster', definition: 'wspierać; pielęgnować' },
    ]);

    const dashWithSemi = 'odporny; elastyczny - resilient';
    expect(parseImportText(dashWithSemi, '\t', '\n')).toEqual([
      { term: 'odporny; elastyczny', definition: 'resilient' },
    ]);
  });

  it('splits multiple meanings on ; , and // while preserving single / and numeric fractions', () => {
    expect(splitMeanings('odporny // elastyczny; wytrzymały, silny')).toEqual([
      'odporny',
      'elastyczny',
      'wytrzymały',
      'silny',
    ]);
    expect(splitMeanings('to target sb/sth')).toEqual(['to target sb/sth']);
    expect(splitMeanings('half (1/2) // połowa')).toEqual(['half', 'połowa']);
    expect(splitMeanings('1/2')).toEqual(['1/2']);
    expect(splitMeanings('zamek (budowla); zamek (w drzwiach)')).toEqual(['zamek']);
  });
});

describe('answerValidator & multiplicity', () => {
  it('strict mode ignores case, punctuation, and parentheses', () => {
    const res = validateWrittenAnswer('RESILIENT!', 'resilient (przymiotnik)', 'strict');
    expect(res.isCorrect).toBe(true);
    expect(res.matchQuality).toBe('exact');
    expect(validateWrittenAnswer('resilent', 'resilient (przymiotnik)', 'strict').isCorrect).toBe(false);
  });

  it('moderate mode marks diacritic/typo matches as approximate instead of exact', () => {
    const exactRes = validateWrittenAnswer('spójny', 'spójny', 'moderate');
    expect(exactRes.isCorrect).toBe(true);
    expect(exactRes.matchQuality).toBe('exact');

    const diacriticRes = validateWrittenAnswer('spojny', 'spójny', 'moderate');
    expect(diacriticRes.isCorrect).toBe(true);
    expect(diacriticRes.matchQuality).toBe('approximate');
    expect(diacriticRes.reasonKey).toBe('diacritics');

    const typoRes = validateWrittenAnswer('nieuniknony', 'nieunikniony', 'moderate');
    expect(typoRes.isCorrect).toBe(true);
    expect(typoRes.matchQuality).toBe('approximate');
    expect(typoRes.reasonKey).toBe('typo');

    expect(validateWrittenAnswer('zupełnie inne', 'nieunikniony', 'moderate').isCorrect).toBe(false);
  });

  it('respects multipleMeanings toggle and accepts meanings in any order', () => {
    expect(validateWrittenAnswer('odporny', 'odporny; elastyczny', 'strict', true).isCorrect).toBe(true);
    expect(validateWrittenAnswer('odporny', 'odporny; elastyczny', 'strict', false).isCorrect).toBe(false);
    expect(validateWrittenAnswer('odporny elastyczny', 'odporny; elastyczny', 'strict', false).isCorrect).toBe(true);

    const reordered = validateWrittenAnswer('elastyczny, odporny', 'odporny; elastyczny', 'strict', true);
    expect(reordered.isCorrect).toBe(true);
    expect(reordered.matchQuality).toBe('exact');

    const slashMeaning = validateWrittenAnswer('elastyczny', 'odporny // elastyczny', 'strict', true);
    expect(slashMeaning.isCorrect).toBe(true);
    expect(slashMeaning.matchQuality).toBe('exact');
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

  it('compacts verbose WebRTC SDP into small tokens and round-trips cleanly', async () => {
    const sampleSdp = [
      'v=0',
      'o=- 5241439028311989876 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'a=group:BUNDLE 0',
      'a=extmap-allow-mixed',
      'a=msid-semantic: WMS',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
      'c=IN IP4 0.0.0.0',
      'a=ice-ufrag:AbCd',
      'a=ice-pwd:EfGhIjKlMnOpQrStUvWxYz12',
      'a=ice-options:trickle',
      'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
      'a=setup:actpass',
      'a=mid:0',
      'a=sctp-port:5000',
      'a=max-message-size:262144',
      'a=candidate:111 1 udp 2113937151 192.168.1.25 54321 typ host generation 0 ufrag AbCd network-id 1 network-cost 10',
      'a=candidate:222 1 udp 1677729535 198.51.100.2 54321 typ srflx raddr 192.168.1.25 rport 54321 generation 0 network-id 1',
      'a=candidate:333 1 udp 2113937151 127.0.0.1 54321 typ host generation 0',
      '',
    ].join('\r\n');

    const desc: RTCSessionDescriptionInit = { type: 'offer', sdp: sampleSdp };
    const compacted = compactSdp(desc);
    expect(compacted).not.toBeNull();
    expect(compacted?.c.length).toBe(2); // loopback filtered out
    const expanded = expandSdp(compacted!);
    expect(expanded.type).toBe('offer');
    expect(expanded.sdp).toContain('a=ice-ufrag:AbCd');
    expect(expanded.sdp).toContain('192.168.1.25 54321 typ host');

    const syncToken = await encodeSdpToken(desc, 'offer', 'sync');
    expect(syncToken.length).toBeLessThan(400);
    expect(isWebRtcOfferToken(syncToken)).toBe(true);
    expect(isWebRtcSyncOfferToken(syncToken)).toBe(true);

    const b44Sample = new Uint8Array([0, 1, 255, 128, 64, 33, 99]);
    expect(decodeBase44(encodeBase44(b44Sample))).toEqual(b44Sample);

    const p2pFrames = buildMultiQrTextFrames(syncToken, 64, 'N4P');
    expect(p2pFrames.length).toBeGreaterThan(1);
    const p2pMap = new Map<number, string>();
    let p2pTotal = 0;
    let p2pEncoding: 'base44' | 'raw' = 'base44';
    for (const f of p2pFrames) {
      const qr = QRCode.create(f, { errorCorrectionLevel: 'M' });
      expect(qr.version).toBeLessThanOrEqual(4);
      const parsed = parseMultiQrTextFrame(f, 'N4P');
      expect(parsed).not.toBeNull();
      if (parsed) {
        p2pTotal = parsed.total;
        p2pEncoding = parsed.encoding ?? 'base44';
        p2pMap.set(parsed.index, parsed.data);
      }
    }
    expect(assembleTextChunks(p2pMap, p2pTotal, p2pEncoding)).toBe(syncToken);

    const decoded = await decodeSdpToken(syncToken);
    expect(decoded.purpose).toBe('sync');
    expect(decoded.desc.type).toBe('offer');
    expect(decoded.desc.sdp).toContain('a=fingerprint:sha-256 AA:BB:CC');

    const answerToken = await encodeSdpToken({ type: 'answer', sdp: sampleSdp.replace('actpass', 'active') }, 'answer');
    expect(isWebRtcAnswerToken(answerToken)).toBe(true);
  });

  it('merges progress sync bundles without duplicating sets or losing newer memory', () => {
    const profileA = createDefaultProfile('PC');
    profileA.stats.totalAnswered = 10;
    profileA.stats.activityByDate = { '2026-12-13': 10 };

    const profileB = createDefaultProfile('Phone');
    profileB.stats.totalAnswered = 18;
    profileB.stats.activityByDate = { '2026-12-13': 12, '2026-12-14': 6 };

    const phoneSetCopy: FlashcardSet = {
      ...mockSet,
      id: 'p2p-copy-id',
      updatedAt: 500,
      cards: mockSet.cards.map((c, idx) => ({ ...c, id: `phone-c-${idx}` })),
    };
    const phoneOnlySet: FlashcardSet = {
      id: 'phone-only',
      title: 'Phone Extra',
      description: 'Extra',
      createdAt: 100,
      updatedAt: 100,
      cards: [
        { id: 'pe-1', term: 'hola', definition: 'cześć', starred: false },
        { id: 'pe-2', term: 'adios', definition: 'pa', starred: false },
      ],
    };

    const localMem = {
      [`${mockSet.id}::1`]: updateCardMemoryRecord(undefined, mockSet.id, '1', true, 1000),
    };
    const remoteMem = {
      [`${phoneSetCopy.id}::phone-c-0`]: updateCardMemoryRecord(
        updateCardMemoryRecord(undefined, phoneSetCopy.id, 'phone-c-0', true, 1000),
        phoneSetCopy.id,
        'phone-c-0',
        true,
        2000
      ),
      [`${phoneOnlySet.id}::pe-1`]: updateCardMemoryRecord(undefined, phoneOnlySet.id, 'pe-1', true, 1500),
    };

    const incomingBundle = buildSyncBundle(profileB, [phoneSetCopy, phoneOnlySet], remoteMem, []);
    const parsedBundle = parseSyncJson(JSON.stringify(incomingBundle));
    expect(parsedBundle).not.toBeNull();

    const merged = mergeSyncBundle(
      { profile: profileA, sets: [mockSet], memory: localMem, sessions: [] },
      parsedBundle!
    );

    // Matched by title+cards instead of duplicating mockSet, plus added phoneOnlySet
    expect(merged.sets.length).toBe(2);
    expect(merged.summary.setsAdded).toBe(1);
    expect(merged.memory[`${mockSet.id}::1`].streak).toBe(2);
    expect(merged.memory[`${phoneOnlySet.id}::pe-1`].streak).toBe(1);
    expect(merged.stats.totalAnswered).toBe(18);
    expect(merged.stats.activityByDate['2026-12-13']).toBe(12);
    expect(merged.stats.activityByDate['2026-12-14']).toBe(6);
  });
});
