import { Controller, Get, Module } from "@nestjs/common";

@Controller("discovery")
export class DiscoveryController {
  @Get()
  discovery() {
    const baseUrl = process.env.PUBLIC_BASE_URL ?? "http://127.0.0.1:4000";
    return {
      name: "standly",
      version: "0.1.0",
      apiBaseUrl: `${baseUrl}/v1`,
      wsUrl: `${baseUrl.replace("http", "ws")}/v1/ws`,
      tlsFingerprint: undefined,
      capabilities: ["desktop", "telegram", "sync", "science", "admin"]
    };
  }
}

@Module({
  controllers: [DiscoveryController]
})
export class DiscoveryModule {}

