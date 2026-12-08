import { z } from 'zod';
import { singleResponse } from './http.js';

/*
 * Played scene marks (API §13.6, release 0.9). The GM's alone: they travel on these routes and never in a snapshot.
 */

export const sceneMarkSchema = z.object({
  /** The session script's note name and the scene's `##` heading. */
  script: z.string(),
  scene: z.string(),
  /** The session the scene was marked in. */
  sessionId: z.string(),
  at: z.string(),
});
export type SceneMarkResponse = z.infer<typeof sceneMarkSchema>;

export const sceneMarksResponseSchema = singleResponse(
  z.object({
    marks: z.array(sceneMarkSchema),
    /** The session script the story is at; `null` with no scripts. */
    current: z.string().nullable(),
  }),
);
export type SceneMarksResponse = z.infer<typeof sceneMarksResponseSchema>['data'];

/** `PUT /scene-marks`: mark a scene played, or take its mark away. */
export const setSceneMarkRequestSchema = z
  .object({ script: z.string(), scene: z.string(), played: z.boolean() })
  .strict();
export type SetSceneMarkRequest = z.infer<typeof setSceneMarkRequestSchema>;
