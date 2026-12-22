import { z } from 'zod';
import { Timestamp } from './entities';
import { CloudShapeSchema } from './cloud';

/*
 * The computer on demand of an account whose bots live in AppuBot Cloud with no computer of their own: one is made
 * when a bot's turn needs hands or the person opens the computer, its home comes back from the last save, and when
 * nothing needs it any more the home is saved and the computer deleted. The apps' computer entry reads where it is
 * (`GET SANDBOX_PATHS.status`, then the `sandbox.status` event), starts one (`POST …/start`) and asks for its
 * screen (`POST …/screen`): links straight to that computer, signed for a minute, that never pass through AppuBot's
 * own servers.
 */

/**
 * Where it is: `none` (no computer now), `starting` (being made), `restoring` (its home is coming back), `ready`,
 * `saving` (its home is being saved before it goes).
 */
export const SandboxPhase = z.enum(['none', 'starting', 'restoring', 'ready', 'saving']);
export type SandboxPhase = z.infer<typeof SandboxPhase>;

export const SandboxStatusSchema = z.object({
  phase: SandboxPhase,
  /** when this phase began */
  since: Timestamp.optional(),
  /** `starting` only: there is no room for a computer right now, and it is tried again each minute */
  waiting: z.literal('room').optional(),
  /** `none` only: why the last one didn't start, or why one can't (`limit`: the plan's computer time is used up) */
  error: z.object({ code: z.enum(['limit', 'failed']), message: z.string().max(300) }).optional(),
  /** `ready`: someone is working on it (a bot's turn, a person watching or in control); it stays while they are */
  busy: z.boolean().optional(),
  /** `ready` and idle: when it will be saved and deleted unless something uses it first */
  endsAt: Timestamp.optional(),
  /** people with its screen open, and whether one of them has control */
  viewers: z.number().int().nonnegative().optional(),
  control: z.boolean().optional(),
  shape: CloudShapeSchema.optional(),
});
export type SandboxStatus = z.infer<typeof SandboxStatusSchema>;

/** how long a screen link is good for opening (the connection it opens stays) */
export const SANDBOX_SCREEN_TTL_S = 60;

/**
 * The screen of a `ready` computer. `desktop`: the VNC socket with the viewers' control channel
 * (`viewerControl.ts`), for a viewer with an RFB client; `?screen=<bot id>` added to it is that bot's own screen.
 * `live`: a gateway socket that answers only the screen's methods (`SANDBOX_LIVE_METHODS`) and sends only its
 * events, for live view and Take control on a device with no RFB client; it takes `connect` with an empty token.
 */
export const SandboxScreenSchema = z.object({
  desktop: z.string().url(),
  live: z.string().url(),
  expiresAt: Timestamp,
});
export type SandboxScreen = z.infer<typeof SandboxScreenSchema>;

/** what the live socket answers; every other method is `unknown_method` there */
export const SANDBOX_LIVE_METHODS: readonly string[] = [
  'system.ping', 'computer.status', 'computer.watch', 'computer.liveAck', 'computer.liveKey', 'computer.control', 'computer.liveInput',
  'browser.status', 'browser.watch', 'browser.control', 'browser.input', 'teach.status', 'teach.input',
];
/** and the events it sends */
export const SANDBOX_LIVE_EVENTS: readonly string[] = [
  'computer.status', 'computer.frame', 'computer.live', 'computer.liveVideo', 'computer.liveState', 'computer.action',
  'browser.frame', 'browser.state', 'teach.updated',
];

/** the backend's routes for it, with the account's session */
export const SANDBOX_PATHS = {
  /** `GET` → `SandboxStatus` */
  status: '/v1/brain/sandbox',
  /** `POST` → `SandboxStatus`: one is made unless one is there or on its way */
  start: '/v1/brain/sandbox/start',
  /** `POST` → `SandboxStatus`: saved and deleted now, unless a bot is working on it */
  stop: '/v1/brain/sandbox/stop',
  /** `POST` → `SandboxScreen`; `409 not_ready` until it is `ready` */
  screen: '/v1/brain/sandbox/screen',
} as const;

/** who has the screen open on the computer itself, as it says it (it changes when a viewer comes or goes) */
export const SandboxPresenceSchema = z.object({ viewers: z.number().int().nonnegative(), control: z.boolean() });
export type SandboxPresence = z.infer<typeof SandboxPresenceSchema>;

export const SandboxEvents = {
  'sandbox.status': SandboxStatusSchema,
  'sandbox.presence': SandboxPresenceSchema,
} as const;
