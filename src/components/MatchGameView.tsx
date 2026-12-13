import React, { useEffect, useState } from 'react';
import { ArrowLeft, Award, RotateCcw, Sparkles, Trophy, Volume2, VolumeX } from 'lucide-react';
import { Flashcard, FlashcardSet, StudyOptions, UserProfile } from '../types';
import { shuffleArray } from '../engine/learnEngine';
import { extractParenthesesHints, splitMeanings } from '../utils/textParser';
import { playCorrectSound, playIncorrectSound, playRoundCompleteSound } from '../utils/sound';
import { t } from '../i18n/translations';

interface MatchGameViewProps {
  set: FlashcardSet;
  options: StudyOptions;
  profile: UserProfile;
  onToggleSound: () => void;
  onBackToLibrary: () => void;
  onFinishGame: (elapsedMs: number, mistakes: number) => void;
  onOpenDiploma: (elapsedMs: number, accuracy: number) => void;
}

interface Tile {
  uid: string;
  cardId: string;
  side: 'term' | 'definition';
  text: string;
  imageUrl?: string;
}

const PAIRS_PER_BOARD = 6;

function buildBoardTiles(cards: Flashcard[], options: StudyOptions): Tile[] {
  const tiles: Tile[] = [];
  for (const card of cards) {
    const termClean = extractParenthesesHints(card.term).cleanText;
    const defMeanings = options.multipleMeanings
      ? splitMeanings(card.definition)
      : [extractParenthesesHints(card.definition).cleanText];
    const defText =
      options.multipleMeanings &&
      options.multipleMeaningsChoiceMode === 'single_meaning' &&
      defMeanings.length > 1
        ? defMeanings[0]
        : extractParenthesesHints(card.definition).cleanText;

    tiles.push({
      uid: `term-${card.id}`,
      cardId: card.id,
      side: 'term',
      text: termClean,
      imageUrl: options.showImagesInPrompt ? card.imageUrl : undefined,
    });
    tiles.push({
      uid: `def-${card.id}`,
      cardId: card.id,
      side: 'definition',
      text: defText,
    });
  }
  return shuffleArray(tiles);
}

export const MatchGameView: React.FC<MatchGameViewProps> = ({
  set,
  options,
  profile,
  onToggleSound,
  onBackToLibrary,
  onFinishGame,
  onOpenDiploma,
}) => {
  const lang = options.uiLanguage;
  const pool = options.starredOnly ? set.cards.filter((c) => c.starred) : set.cards;
  const activePool = pool.length >= 2 ? pool : set.cards;

  const [boards, setBoards] = useState<Flashcard[][]>([]);
  const [boardIndex, setBoardIndex] = useState(0);
  const [tiles, setTiles] = useState<Tile[]>([]);
  const [matchedIds, setMatchedIds] = useState<string[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [wrongPair, setWrongPair] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finished, setFinished] = useState(false);

  const initGame = () => {
    const shuffled = shuffleArray(activePool);
    const chunks: Flashcard[][] = [];
    for (let i = 0; i < shuffled.length; i += PAIRS_PER_BOARD) {
      chunks.push(shuffled.slice(i, i + PAIRS_PER_BOARD));
    }
    setBoards(chunks);
    setBoardIndex(0);
    setTiles(buildBoardTiles(chunks[0] ?? [], options));
    setMatchedIds([]);
    setSelectedUid(null);
    setWrongPair([]);
    setMistakes(0);
    setElapsedMs(0);
    setFinished(false);
  };

  useEffect(() => {
    initGame();
  }, [set.id, options.starredOnly]);

  useEffect(() => {
    if (finished) return;
    const id = window.setInterval(() => {
      setElapsedMs((prev) => prev + 100);
    }, 100);
    return () => window.clearInterval(id);
  }, [finished]);

  const bestTimeMs = profile.stats.bestMatchTimesMs[set.id];

  const handleTileClick = (tile: Tile) => {
    if (finished || matchedIds.includes(tile.cardId) || wrongPair.length > 0) return;

    if (!selectedUid) {
      setSelectedUid(tile.uid);
      return;
    }

    if (selectedUid === tile.uid) {
      setSelectedUid(null);
      return;
    }

    const firstTile = tiles.find((x) => x.uid === selectedUid);
    if (!firstTile) {
      setSelectedUid(tile.uid);
      return;
    }

    if (firstTile.cardId === tile.cardId && firstTile.side !== tile.side) {
      // Match!
      if (options.soundEffects) playCorrectSound();
      const nextMatched = [...matchedIds, tile.cardId];
      setMatchedIds(nextMatched);
      setSelectedUid(null);

      const currentBoardCards = boards[boardIndex] ?? [];
      if (nextMatched.length >= currentBoardCards.length) {
        if (boardIndex + 1 < boards.length) {
          const nextBoard = boardIndex + 1;
          setTimeout(() => {
            setBoardIndex(nextBoard);
            setTiles(buildBoardTiles(boards[nextBoard], options));
            setMatchedIds([]);
          }, 260);
        } else {
          if (options.soundEffects) playRoundCompleteSound();
          setFinished(true);
          onFinishGame(elapsedMs, mistakes);
        }
      }
    } else {
      // Mismatch + 0.5s penalty
      if (options.soundEffects) playIncorrectSound();
      setMistakes((m) => m + 1);
      setElapsedMs((ms) => ms + 500);
      setWrongPair([firstTile.uid, tile.uid]);
      setSelectedUid(null);
      setTimeout(() => setWrongPair([]), 380);
    }
  };

  const totalPairs = activePool.length;
  const accuracy = totalPairs + mistakes > 0 ? Math.round((totalPairs / (totalPairs + mistakes)) * 100) : 100;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn-icon" onClick={onBackToLibrary} title={t(lang, 'backToSets')}>
              <ArrowLeft size={18} />
            </button>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                {set.title} - {t(lang, 'matchTitle')}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {t(lang, 'matchBoard', { current: boardIndex + 1, total: Math.max(1, boards.length) })}
                {bestTimeMs ? ` • ${t(lang, 'matchBestTime')}: ${(bestTimeMs / 1000).toFixed(1)}s` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="badge" style={{ fontSize: '0.95rem', padding: '6px 14px' }}>
              ⏱ {(elapsedMs / 1000).toFixed(1)}s
            </div>
            <button type="button" className="btn-icon" onClick={onToggleSound}>
              {options.soundEffects ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {!finished ? (
          <div className="animate-in">
            <p style={{ marginTop: 0, color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
              {t(lang, 'matchSubtitle')}
            </p>
            <div className="match-grid">
              {tiles.map((tile) => {
                const isMatched = matchedIds.includes(tile.cardId);
                const isSelected = selectedUid === tile.uid;
                const isWrong = wrongPair.includes(tile.uid);

                return (
                  <button
                    key={tile.uid}
                    type="button"
                    disabled={isMatched}
                    onClick={() => handleTileClick(tile)}
                    className={`match-tile ${isSelected ? 'selected' : ''} ${
                      isWrong ? 'incorrect animate-shake' : ''
                    } ${isMatched ? 'matched' : ''}`}
                  >
                    {tile.imageUrl && (
                      <img
                        src={tile.imageUrl}
                        alt=""
                        style={{ width: 42, height: 32, borderRadius: 6, objectFit: 'cover' }}
                      />
                    )}
                    <span>{tile.text}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="study-card animate-in" style={{ textAlign: 'center', padding: '44px 28px' }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: '50%',
                background: 'var(--success-bg)',
                border: '2px solid var(--success)',
                display: 'grid',
                placeItems: 'center',
                margin: '0 auto 18px',
              }}
            >
              <Trophy size={30} color="var(--success)" />
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.7rem' }}>{t(lang, 'matchFinishTitle')}</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: 22 }}>
              {(elapsedMs / 1000).toFixed(1)}s • {accuracy}% ({t(lang, 'matchMistakes', { count: mistakes })})
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={initGame}>
                <RotateCcw size={16} /> {t(lang, 'matchPlayAgain')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onOpenDiploma(elapsedMs, accuracy)}
              >
                <Award size={16} /> {t(lang, 'openDiploma')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onBackToLibrary}>
                <Sparkles size={16} /> {t(lang, 'backToSets')}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
