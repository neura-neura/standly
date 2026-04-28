import { Controller, Get, Module, Query, Req, UseGuards } from "@nestjs/common";
import { summarizeEvents } from "@standly/domain";
import { StoreService } from "../core/store.service.js";
import { AuthenticatedRequest, JwtAuthGuard } from "./auth.module.js";

const isoDate = (value = new Date()) => value.toISOString().slice(0, 10);

@Controller("stats")
@UseGuards(JwtAuthGuard)
export class StatsController {
  constructor(private readonly store: StoreService) {}

  @Get("summary")
  summary(
    @Req() request: AuthenticatedRequest,
    @Query("date") date?: string,
    @Query("period") periodRaw?: string,
    @Query("bucket") bucket?: string
  ) {
    const period = periodRaw === "week" || periodRaw === "month" ? periodRaw : "day";
    return this.store.getSummaryForPeriod(request.user!.sub, period, bucket ?? (period === "day" ? date ?? isoDate() : undefined));
  }

  @Get("overview")
  overview(@Req() request: AuthenticatedRequest) {
    return {
      day: this.store.getSummaryForPeriod(request.user!.sub, "day"),
      week: this.store.getSummaryForPeriod(request.user!.sub, "week"),
      month: this.store.getSummaryForPeriod(request.user!.sub, "month")
    };
  }

  @Get("series")
  series(@Req() request: AuthenticatedRequest, @Query("days") daysRaw?: string) {
    const days = Math.max(1, Math.min(90, Number(daysRaw ?? 7)));
    const userEvents = this.store.events.get(request.user!.sub) ?? [];
    const series = Array.from({ length: days }, (_, index) => {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() - (days - index - 1));
      const bucket = isoDate(date);
      const summary = summarizeEvents(
        userEvents.filter((event) => event.startedAt.startsWith(bucket)),
        bucket
      );
      return {
        bucket,
        sittingMinutes: summary.sittingMinutes,
        standingMinutes: summary.standingMinutes,
        movingMinutes: summary.movingMinutes,
        pausedMinutes: summary.pausedMinutes
      };
    });
    return series;
  }
}

@Module({
  controllers: [StatsController]
})
export class StatsModule {}
