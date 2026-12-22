/**
 * The cloud brain as the desktop's window reaches it: the Mac's core holds the brain's socket for the signed-in
 * account (protocol `brain.ts`, client `BrainClient`) and the window talks to the core (`brain.*`, owner only). Nothing
 * here is used unless the account's overview says the brain is on (`CloudAccountView.brain`).
 */
import { z } from 'zod';
import { BotSchema } from './entities';
import { BrainChatSchema, BrainEntrySchema, BrainFilesSchema, BrainNoticeSchema, BrainStatusSchema, BrainTaskSchema, BrainTurnState } from './brain';
import { PlanId, PlanSignInCodeSchema, PlanSignInSchema, PlanSignInStartedSchema, PlansViewSchema } from './planSignIn';

/** the core's socket to the brain: `stopped` once the brain refused (switched off, the free week over) */
export const BrainLinkState = z.enum(['idle', 'connecting', 'open', 'stopped']);
export type BrainLinkState = z.infer<typeof BrainLinkState>;

/** what the window shows of the brain (`brain.view`, and `brain.updated` on every change) */
export const BrainViewSchema = z.object({
  /** the account's brain is on and this Mac follows it */
  on: z.boolean(),
  link: BrainLinkState,
  /** the code the brain last refused with (`brain_off`, `free_ended`…) */
  error: z.string().optional(),
  status: BrainStatusSchema.nullable(),
  /** when `status` was read */
  statusAt: z.number().int().optional(),
  bots: z.array(BotSchema),
  chats: z.array(BrainChatSchema),
  tasks: z.array(BrainTaskSchema),
  /** each chat's turn still going (queued or running), by chat id */
  turns: z.record(z.string(), z.object({ turnId: z.string(), state: BrainTurnState })),
});
export type BrainView = z.infer<typeof BrainViewSchema>;

const ok = z.object({ ok: z.literal(true) });
const ChatId = z.string().min(1).max(64);

export const BrainGatewayMethods = {
  'brain.view': { params: z.object({ refresh: z.boolean().optional() }).default({}), result: BrainViewSchema },
  /** one chat's entries, oldest first (read from the brain the first time, kept by the core after) */
  'brain.entries': { params: z.object({ chatId: ChatId }), result: z.object({ entries: z.array(BrainEntrySchema) }) },
  /** a message to `chatId`, or a new chat with `botId`; answers once the brain took it */
  'brain.send': {
    params: z.object({ text: z.string().min(1).max(32_000), chatId: ChatId.optional(), botId: ChatId.optional(), clientId: z.string().min(1).max(64) })
      .refine((p) => !!(p.chatId || p.botId), { message: 'chatId or botId is required' }),
    result: z.object({ chatId: z.string(), turnId: z.string() }),
  },
  'brain.cancel': { params: z.object({ turnId: z.string().min(1).max(64) }), result: ok },
  /** stop a task, or answer one waiting for the person */
  'brain.task': { params: z.object({ taskId: z.string().min(1).max(64), action: z.enum(['cancel', 'message']), text: z.string().min(1).max(32_000).optional() }), result: ok },
  'brain.rename': { params: z.object({ chatId: ChatId, title: z.string().min(1).max(200) }), result: BrainChatSchema },
  'brain.delete': { params: z.object({ chatId: ChatId }), result: ok },
  /** a folder of the saved home */
  'brain.files': { params: z.object({ path: z.string().max(4096).default('/') }), result: BrainFilesSchema },
  /** a file of the saved home, saved to this Mac's Downloads: where it went */
  'brain.download': { params: z.object({ path: z.string().min(1).max(4096) }), result: z.object({ path: z.string() }) },
  /** the person's own AI plans for the cloud computers (`planSignIn.ts`): each plan and its connection */
  'brain.plans': { params: z.object({}).default({}), result: PlansViewSchema },
  /** starts a plan's sign-in: its link and code */
  'brain.planSignIn': { params: z.object({ plan: PlanId }), result: PlanSignInStartedSchema },
  /** a sign-in as it is now (polled while `waiting`) */
  'brain.planSignInGet': { params: z.object({ id: z.string().min(1).max(64) }), result: PlanSignInSchema },
  /** the code the maker's page showed, sent back (`PlanSignIn.codeBack`) */
  'brain.planSignInCode': { params: PlanSignInCodeSchema.extend({ id: z.string().min(1).max(64) }), result: PlanSignInSchema },
  'brain.planSignInCancel': { params: z.object({ id: z.string().min(1).max(64) }), result: PlanSignInSchema },
  'brain.planDisconnect': { params: z.object({ plan: PlanId }), result: ok },
} as const;

export const BrainGatewayEvents = {
  'brain.updated': BrainViewSchema,
  /** a committed entry (new, or a step's later state) */
  'brain.entry': BrainEntrySchema,
  /** a turn's answer as it streams (the whole text so far); may be dropped */
  'brain.live': z.object({ chatId: z.string(), turnId: z.string(), text: z.string().optional(), reasoning: z.string().optional() }),
  'brain.notice': BrainNoticeSchema,
  /** the brain couldn't replay what this Mac missed: the window reads its chats again */
  'brain.resync': z.object({}),
} as const;
