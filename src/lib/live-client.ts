import type { Socket } from "socket.io-client";
import type { Ack } from "@/types/live";
export async function socketCall<T>(
  socket: Socket,
  event: string,
  input: unknown,
): Promise<T> {
  const result = (await socket
    .timeout(10000)
    .emitWithAck(event, input)) as Ack<T>;
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
