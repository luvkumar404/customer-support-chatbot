import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import Redis from "ioredis";
import { ZodError } from "zod";
import { getEnv, getAuthEnv } from "@/lib/env";
import { getLiveEnv } from "@/lib/live-env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getPrisma } from "@/lib/prisma";
import { conversationInput, typingInput } from "@/schemas/live";
import {
  LiveRepository,
  liveDispatchRepository,
} from "@/server/repositories/live.repository";
import {
  authenticateLive,
  validatePrincipal,
  organizationOf,
  inbox,
  getLiveSnapshot,
  sendLiveMessage,
  setAvailability,
  transitionConversation,
} from "@/server/services/live.service";
import {
  consumeWidgetLimit,
  widgetIp,
} from "@/server/services/widget-limit.service";
import type { LivePrincipal, Ack } from "@/types/live";
const agentRoom = (org: string) => `org:${org}:agents`;
const room = (org: string, id: string) => `org:${org}:conversation:${id}`;

export async function createLiveServer(
  options: { port?: number; host?: string } = {},
) {
  const env = getLiveEnv();
  const processId = randomUUID();
  const appOrigin = new URL(getAuthEnv().AUTH_URL).origin;
  const pub = new Redis(getEnv().REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    connectTimeout: 3000,
    commandTimeout: 3000,
    enableOfflineQueue: false,
  });
  const sub = pub.duplicate();
  pub.on("error", () =>
    logger.warn(
      { dependency: "socket-redis" },
      "Realtime Redis connection failed",
    ),
  );
  sub.on("error", () => {});
  await Promise.all([pub.connect(), sub.connect()]);
  let stopping = false;
  const http = createServer(async (request, response) => {
    if (request.url !== "/health") {
      response.writeHead(404).end();
      return;
    }
    const checks = await Promise.allSettled([
      getPrisma().$queryRaw`SELECT 1`,
      pub.ping(),
    ]);
    const ok =
      !stopping &&
      checks.every((c) => c.status === "fulfilled") &&
      sub.status === "ready";
    response
      .writeHead(ok ? 200 : 503, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify({ status: ok ? "ok" : "unavailable" }));
  });
  const io = new Server(http, {
    cors: { origin: appOrigin, credentials: true },
    transports: ["websocket", "polling"],
    maxHttpBufferSize: 16384,
    allowRequest: (request, next) =>
      next(null, request.headers.origin === appOrigin),
    pingInterval: 10000,
    pingTimeout: 15000,
  });
  io.adapter(
    createAdapter(pub, sub, {
      key: env.SOCKET_REDIS_PREFIX,
      requestsTimeout: 3000,
    }),
  );
  io.use(async (socket, next) => {
    try {
      const principal = await authenticateLive(
        socket.handshake.auth,
        socket.request.headers.cookie ?? "",
      );
      socket.data.principal = principal;
      if (principal.kind === "agent")
        await new LiveRepository(principal.actor.organizationId).connection(
          principal.actor.membershipId,
          socket.id,
          processId,
        );
      next();
    } catch {
      next(new Error("Live chat authentication failed."));
    }
  });
  io.on("connection", (socket) => {
    const original = socket.data.principal as LivePrincipal;
    socket.on("error", () => socket.disconnect(true));
    const org = organizationOf(original);
    let windowStart = Date.now();
    let count = 0;
    socket.use((_packet, next) => {
      if (Date.now() - windowStart > 1000) {
        windowStart = Date.now();
        count = 0;
      }
      if (++count > 40) return next(new Error("Too many events."));
      next();
    });
    const authorized = async () => {
      const p = await validatePrincipal(original);
      socket.data.principal = p;
      return p;
    };
    const on = (
      event: string,
      handler: (p: LivePrincipal, input: unknown) => Promise<unknown>,
    ) => {
      socket.on(event, async (input: unknown, ack?: (result: Ack) => void) => {
        if (typeof ack !== "function") return;
        try {
          if (pub.status !== "ready" || sub.status !== "ready")
            throw new AppError(503, "Live chat is temporarily unavailable.");
          const p = await authorized();
          const result = await handler(p, input);
          ack({ ok: true, data: result });
        } catch (error) {
          ack({
            ok: false,
            error:
              error instanceof AppError
                ? error.message
                : error instanceof ZodError
                  ? "Check your input."
                  : "This action could not be completed.",
            status: error instanceof AppError ? error.status : 400,
          });
          if (error instanceof AppError && [401, 403].includes(error.status))
            socket.disconnect(true);
        }
      });
    };
    if (original.kind === "agent") {
      void socket.join(agentRoom(org));
    }
    on("inbox:get", async (p) => inbox(p));
    on("availability:set", async (p, input) => {
      if (p.kind === "agent")
        await new LiveRepository(org).connection(
          p.actor.membershipId,
          socket.id,
          processId,
        );
      return setAvailability(p, input);
    });
    on("conversation:join", async (p, input) => {
      const { conversationId } = conversationInput.parse(input);
      const snapshot = await getLiveSnapshot(p, conversationId);
      await socket.join(room(org, conversationId));
      return snapshot;
    });
    on("conversation:leave", async (_p, input) => {
      const { conversationId } = conversationInput.parse(input);
      await socket.leave(room(org, conversationId));
    });
    on("message:send", async (p, input) => {
      if (p.kind === "customer") {
        const ip = widgetIp(
          new Request(`${appOrigin}/`, {
            headers: {
              "x-forwarded-for":
                socket.handshake.headers["x-forwarded-for"]?.toString() ?? "",
            },
          }),
        );
        await consumeWidgetLimit("chat", `${p.key}:ip:${ip}`);
        await consumeWidgetLimit("chat", `${p.key}:customer:${p.customerId}`);
      } else
        await consumeWidgetLimit("read", `live-agent:${p.actor.membershipId}`);
      return sendLiveMessage(p, input);
    });
    on("conversation:transition", transitionConversation);
    on("typing:set", async (p, input) => {
      const data = typingInput.parse(input);
      const c = await new LiveRepository(org).accessible(
        data.conversationId,
        p,
      );
      if (
        c.status !== "HUMAN" ||
        (p.kind === "agent" && c.assignedAgentId !== p.actor.membershipId)
      )
        return;
      socket.to(room(org, c.id)).emit("typing", {
        conversationId: c.id,
        kind: p.kind,
        active: data.active,
      });
    });
    const heartbeat = setInterval(() => {
      void authorized()
        .then(async (p) => {
          if (p.kind === "agent")
            await new LiveRepository(org).connection(
              p.actor.membershipId,
              socket.id,
              processId,
            );
        })
        .catch(() => socket.disconnect(true));
    }, 10000);
    socket.on("disconnect", () => {
      clearInterval(heartbeat);
      if (original.kind === "agent")
        void new LiveRepository(org).disconnect(socket.id).catch(() => {});
    });
  });
  let dispatching = false;
  let reconciling = false;
  const dispatch = async () => {
    if (
      dispatching ||
      stopping ||
      pub.status !== "ready" ||
      sub.status !== "ready"
    )
      return;
    dispatching = true;
    try {
      const events = await liveDispatchRepository.pending();
      for (const event of events)
        io.to(agentRoom(event.organizationId))
          .to(room(event.organizationId, event.conversationId))
          .emit("conversation:changed", {
            conversationId: event.conversationId,
          });
      if (events.length)
        await liveDispatchRepository.published(events.map((e) => e.id));
    } catch {
      logger.warn(
        { code: "LIVE_DISPATCH_RETRY" },
        "Conversation notifications will retry",
      );
    } finally {
      dispatching = false;
    }
  };
  const reconcile = async () => {
    if (reconciling || stopping) return;
    reconciling = true;
    try {
      await liveDispatchRepository.cleanup();
      for (const org of await liveDispatchRepository.organizations())
        await new LiveRepository(org).reconcile();
      await liveDispatchRepository.prune();
    } catch {
      logger.warn({ code: "ASSIGNMENT_RETRY" }, "Agent assignment will retry");
    } finally {
      reconciling = false;
    }
  };
  const dispatchTimer = setInterval(() => void dispatch(), 250);
  const reconcileTimer = setInterval(() => void reconcile(), 5000);
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(
      options.port ?? env.SOCKET_PORT,
      options.host ?? env.SOCKET_HOST,
      resolve,
    );
  });
  return {
    io,
    http,
    port: (http.address() as { port: number }).port,
    async close() {
      stopping = true;
      clearInterval(dispatchTimer);
      clearInterval(reconcileTimer);
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await liveDispatchRepository.removeProcess(processId);
      for (const org of await liveDispatchRepository.organizations())
        await new LiveRepository(org).reconcile();
      pub.disconnect();
      sub.disconnect();
    },
  };
}
