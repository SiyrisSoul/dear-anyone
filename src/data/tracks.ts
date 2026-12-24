import type { TrackId, TrackMeta } from '../types';

export const EP_COVER_URL = '/media/cover-plate.webp';

export const TRACKS: Record<TrackId, TrackMeta> = {
  track1: {
    id: 'track1',
    index: 0,
    fileStem: 'I-Wrote-You-Here-Instead',
    title: 'I Wrote You Here Instead',
    romanNumeral: 'I',
    durationSec: 260.56,
    audioUrl: '/media/I-Wrote-You-Here-Instead.mp3',
    coverUrl: '/media/I-Wrote-You-Here-Instead.jpg',
    lyricsTxtUrl: '/media/I-Wrote-You-Here-Instead.txt',
    lyricsJsonUrl: '/media/I-Wrote-You-Here-Instead.json',
  },
  track2: {
    id: 'track2',
    index: 1,
    fileStem: 'Tell-Me-Something-Specific',
    title: 'Tell Me Something Specific',
    romanNumeral: 'II',
    durationSec: 285,
    audioUrl: '/media/Tell-Me-Something-Specific.mp3',
    coverUrl: '/media/Tell-Me-Something-Specific.jpg',
    lyricsTxtUrl: '/media/Tell-Me-Something-Specific.txt',
    lyricsJsonUrl: '/media/Tell-Me-Something-Specific.json',
  },
};

export const TRACK_LIST: TrackMeta[] = [TRACKS.track1, TRACKS.track2];
