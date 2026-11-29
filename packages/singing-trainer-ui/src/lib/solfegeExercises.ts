export const SOLFEGE_EXERCISE_GROUPS = [
  {
    name: 'major',
    exercises: [
      { id: 'ladukhin-1-2', name: '1-2', start: 1 },
      { id: 'ladukhin-1-3', name: '1-3', start: 51 },
      { id: 'ladukhin-1-4', name: '1-4', start: 101 },
      { id: 'ladukhin-1-5', name: '1-5', start: 151 },
      { id: 'ladukhin-1-6', name: '1-6', start: 201 },
      { id: 'ladukhin-1-8', name: '1-8', start: 251 },
    ],
  },
  {
    name: 'Minor',
    exercises: [
      { id: 'ladukhin-6-3', name: '6-3', start: 501, sourceSpeakingMidi: 57 },
    ],
  },
] as const;

export type SolfegeExercise = (typeof SOLFEGE_EXERCISE_GROUPS)[number]['exercises'][number];
