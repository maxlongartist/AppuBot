/**
 * Where a spoken or typed request goes (`Router`): a few steps on the screen now (the fast lane), a longer job for a
 * bot, or a question answered from what is on screen (Guide: it points and writes, never acts).
 *
 * - A bot named the way people hand work over ("ask Ledger to …", "tell Ledger …", "Ledger, …", "Ledger se kaho …")
 *   gets it, as does "ask my bot to …" (the default bot). Opening an app with a bot's name is not a hand-off.
 * - Otherwise the fast check picks (`route`, text only, with the app in front); with no answer a question goes to
 *   the answer lane and everything else to the fast lane, so a missing check never sends work away.
 * - Long jobs go to Settings' default bot (`settings.heyAppu.defaultBot`, an id or a name), else the bot used last.
 *
 * The hand-off is an ordinary `chat.send` to the bot's current chat, marked `Message.heyAppu` so the chat says where it
 * came from, waiting behind any turn the bot is in; its turn leaves AppuBot where it is when it ends. `warm` starts
 * the bot's agent when the island opens, so the hand-off doesn't wait for it.
 */
import type { Bot, HeyAppuAppRef } from '@appubot/protocol';
import type { Decider, Route, Router } from './contracts';
import { readAnswers } from './decider';

export type HandoffOrigin = 'voice' | 'typed';
/** where a hand-off went: the bot, its chat, and `cloud` for one of the account's brain's bots */
export interface Handed { botId: string; threadId: string; computer?: 'cloud' }
/** a message sent; the brain's bots answer once the cloud took it */
export interface Sent { threadId: string; agentMessageId: string; computer?: 'cloud' }

export interface RouteParts {
  bots(): readonly Pick<Bot, 'id' | 'name'>[];
  /** Settings' default bot for long jobs (an id or a name) */
  defaultBot(): string | undefined;
  /** the bot the person talked to last */
  recentBot(): string | undefined;
  /** the fast check, when one is set up (undefined: rules only) */
  decider?(): Promise<Decider | undefined>;
  /** send to the bot's current chat; the reply's id comes back (the cloud's bots: once the cloud took it) */
  send(botId: string, text: string, o: { preface: string; origin: HandoffOrigin }): Sent | Promise<Sent>;
  /** the bot's agent, started ahead of its first message */
  warm(botId: string): void;
  /** the turn answering it doesn't bring AppuBot forward */
  stayBehind?(agentMessageId: string): void;
}

const QUICK: Route = { lane: 'quick' };
/** A name that is a bot's: whole words, any case. */
const named = (text: string, name: string): boolean => text.toLowerCase() === name.toLowerCase();

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Ways people hand a job to someone by name, `N` standing for the name. */
const HANDOVER = [
  '^(?:please |can you |could you )?(?:ask|tell|get|have|let) N(?: to| about| that|,| )',
  '^(?:hey |ok |okay )?N[,:] +\\S',
  '^(?:send|give|hand|pass) (?:this|that|it) (?:over )?to N\\b',
  '^(?:send|give|hand|pass) (?:this|that|it) (?:over )?to N$',
  '^N (?:se|ko) (?:kaho|bolo|puchho|poochho|kahiye|boliye)\\b',
  '^N (?:से|को) (?:कहो|बोलो|पूछो|कहिए|बोलिए)',
];
/** Hey Appu's own name, which no bot answers to here. */
const SELF = /^(?:hey |ok |okay )?appu$|^अप्पू$/iu;
/** The same, to "my bot" / "a bot": the default bot. */
const ANY_BOT = /^(?:please |can you |could you )?(?:(?:ask|tell|get|have|let) (?:my|a|the) (?:bot|agent)\b|(?:send|give|hand|pass) (?:this|that|it) (?:over |off )?to (?:my|a|the) (?:bot|agent)\b|hand (?:this|that|it) off\b)/i;
/** A question rather than a job, for when no fast check answers. */
const QUESTION = /^(?:what|what's|whats|why|how|who|whose|whom|when|where|which|is|are|does|did|was|were|explain|tell me|kya|kaun|kyun|kyon|kaise|kab|kahan|क्या|कौन|क्यों|कैसे|कब|कहाँ|कहां)(?=[\s,]|$)|\?\s*$/iu;

export class HeyAppuRouter implements Router {
  constructor(private readonly parts: RouteParts) {}

  /** A bot by id or by name as said; undefined when there's none of that name. */
  find(said: string | undefined): Pick<Bot, 'id' | 'name'> | undefined {
    if (!said) return undefined;
    const bots = this.parts.bots();
    const s = said.trim();
    return bots.find((b) => b.id === s) ?? bots.find((b) => named(s, b.name)) ?? bots.find((b) => named(s.replace(/^@/, ''), b.name));
  }

  /** The bot long jobs go to: Settings' pick, else the one used last, else the first. */
  defaultBot(): Pick<Bot, 'id' | 'name'> | undefined {
    return this.find(this.parts.defaultBot()) ?? this.find(this.parts.recentBot()) ?? this.parts.bots()[0];
  }

  /** The bot the request names the way people hand work over (the longest name first, so "Ledger Pro" beats "Ledger"). */
  addressed(text: string): Pick<Bot, 'id' | 'name'> | undefined {
    const t = text.trim().replace(/\s+/g, ' ');
    // a bot called Appu would answer to Hey Appu's own name
    const bots = [...this.parts.bots()].filter((b) => b.name.trim() && !SELF.test(b.name.trim())).sort((a, b) => b.name.length - a.name.length);
    for (const bot of bots) {
      const name = esc(bot.name.trim().replace(/\s+/g, ' '));
      if (HANDOVER.some((p) => new RegExp(p.replace('N', `@?${name}`), 'iu').test(t))) return bot;
    }
    return undefined;
  }

  async route(text: string, app: HeyAppuAppRef | undefined, signal: AbortSignal): Promise<Route> {
    if (!this.parts.bots().length) return this.offline(text);
    const bot = this.addressed(text);
    if (bot) return { lane: 'bot', botId: bot.id };
    if (ANY_BOT.test(text.trim())) {
      const d = this.defaultBot();
      return d ? { lane: 'bot', botId: d.id } : QUICK;
    }
    const decider = await this.parts.decider?.().catch(() => undefined);
    if (!decider || signal.aborted) return this.offline(text);
    let lane: string | undefined;
    try {
      const answers = await decider.decide([{ name: 'route', options: ['quick', 'bot', 'answer'] }], { text: `Request: ${text}`, ...(app ? { state: { app: app.name } } : {}) }, signal);
      lane = readAnswers(answers).choice('route');
    } catch {
      return this.offline(text);
    }
    if (lane === 'bot') {
      const d = this.defaultBot();
      return d ? { lane: 'bot', botId: d.id } : QUICK;
    }
    if (lane === 'answer') return { lane: 'answer' };
    if (lane === 'quick') return QUICK;
    return this.offline(text);
  }

  /** With no fast check: a question is answered, anything else goes to the fast lane. */
  private offline(text: string): Route {
    return QUESTION.test(text.trim()) ? { lane: 'answer' } : QUICK;
  }

  warm(): void {
    const bot = this.defaultBot();
    if (bot) this.parts.warm(bot.id);
  }

  /** Gives `text` to the bot `to` names (an id or a name as said; absent or unknown: the default bot). */
  handoff(text: string, to: string | undefined, origin: HandoffOrigin): Handed | Promise<Handed> {
    const bot = this.find(to) ?? this.defaultBot();
    if (!bot) throw new Error('there is no bot to hand it to');
    const preface = origin === 'voice'
      ? '(The person said this to Hey Appu, AppuBot’s voice and screen mode, which handed it to you. Work on it as their message.)'
      : '(The person typed this to Hey Appu, AppuBot’s voice and screen mode, which handed it to you. Work on it as their message.)';
    const done = (sent: Sent): Handed => {
      // the cloud's turn has no window here to bring forward
      if (!sent.computer) this.parts.stayBehind?.(sent.agentMessageId);
      return { botId: bot.id, threadId: sent.threadId, ...(sent.computer ? { computer: sent.computer } : {}) };
    };
    const sent = this.parts.send(bot.id, text, { preface, origin });
    return 'then' in sent ? sent.then(done) : done(sent);
  }
}
