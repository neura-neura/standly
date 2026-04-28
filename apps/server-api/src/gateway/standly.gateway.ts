import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";

@Injectable()
@WebSocketGateway({
  namespace: "/v1/ws",
  cors: { origin: true, credentials: true }
})
export class StandlyGateway {
  constructor(private readonly jwtService: JwtService) {}

  @WebSocketServer()
  private server?: Server;

  public emitTopic(topic: string, payload: unknown) {
    this.server?.emit(topic, payload);
  }

  public emitToUser(userId: string, topic: string, payload: unknown) {
    this.server?.to(this.userRoom(userId)).emit(topic, payload);
  }

  public emitToUserExceptDevice(userId: string, deviceId: string | undefined, topic: string, payload: unknown) {
    if (!deviceId) {
      this.emitToUser(userId, topic, payload);
      return;
    }
    this.server?.to(this.userRoom(userId)).except(this.deviceRoom(userId, deviceId)).emit(topic, payload);
  }

  public isUserConnected(userId: string) {
    const adapter = this.server?.sockets?.adapter;
    const rooms = adapter?.rooms;
    if (!rooms) {
      return false;
    }
    const room = rooms.get(this.userRoom(userId));
    return Boolean(room && room.size > 0);
  }

  public handleConnection(client: Socket) {
    try {
      const token = this.extractToken(client);
      const payload = this.jwtService.verify(token) as {
        sub?: string;
        kind?: string;
      };
      if (!payload.sub || payload.kind === "refresh") {
        client.disconnect(true);
        return;
      }

      const deviceId = this.extractDeviceId(client);
      client.data.userId = payload.sub;
      client.data.deviceId = deviceId;
      client.join(this.userRoom(payload.sub));
      if (deviceId) {
        client.join(this.deviceRoom(payload.sub, deviceId));
      }
    } catch {
      client.disconnect(true);
    }
  }

  private extractToken(client: Socket) {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === "string" && authToken.trim()) {
      return authToken;
    }

    const authorization = client.handshake.headers.authorization;
    if (typeof authorization === "string" && authorization.startsWith("Bearer ")) {
      return authorization.slice("Bearer ".length);
    }

    throw new Error("missing_token");
  }

  private extractDeviceId(client: Socket) {
    const authDeviceId = client.handshake.auth?.deviceId;
    if (typeof authDeviceId === "string" && authDeviceId.trim()) {
      return authDeviceId.trim();
    }
    const queryDeviceId = client.handshake.query.deviceId;
    return typeof queryDeviceId === "string" && queryDeviceId.trim() ? queryDeviceId.trim() : undefined;
  }

  private userRoom(userId: string) {
    return `user:${userId}`;
  }

  private deviceRoom(userId: string, deviceId: string) {
    return `device:${userId}:${deviceId}`;
  }
}
