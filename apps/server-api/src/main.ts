import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import cors from "@fastify/cors";
import { AppModule } from "./app.module.js";

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
  await app.register(cors, {
    origin: process.env.CORS_ORIGINS?.split(",") ?? true,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
  });
  app.setGlobalPrefix("v1");

  const host = process.env.SERVER_HOST ?? "0.0.0.0";
  const port = Number(process.env.SERVER_PORT ?? 4000);

  await app.listen({ host, port });
}

bootstrap();
