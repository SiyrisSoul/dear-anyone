import { describe, expect, it } from 'vitest';
import { listeningEdition, TRACKS } from './tracks';

describe('journal entry links', () => {
  it.each([
    ['', 'track1'], ['?track=1', 'track1'], ['?track=2', 'track2'],
    ['?track=02', 'track1'], ['?track=3', 'track1'], ['?track=2&play=1&cue=15', 'track2'],
  ])('opens %s at the beginning using the original recordings', (query, id) => {
    const edition = listeningEdition(query);
    expect(edition.firstTrack).toBe(id);
    expect(edition.cue).toBe(0);
    const label = id === 'track2' ? 'Play song II' : 'Play song I';
    expect(edition.label).toBe(label);
    expect(edition.recordings).toBe(TRACKS);
  });

  it('keeps the two existing audition links separate from ordinary links', () => {
    for (const take of ['original', 'reply']) {
      const edition = listeningEdition('?audition=' + take + '&track=1');
      expect(edition.firstTrack).toBe('track2');
      expect(edition.cue).toBe(184);
      expect(edition.recordings.track2 === TRACKS.track2).toBe(take === 'original');
    }
  });
});
