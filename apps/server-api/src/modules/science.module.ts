import { Controller, Get, Module, Query } from "@nestjs/common";
import { scientificProfiles } from "@standly/domain";
import { localizeProfile, resolveLocale } from "@standly/i18n";

@Controller("science")
export class ScienceController {
  @Get("profiles")
  profiles(@Query("lang") lang?: string) {
    const locale = resolveLocale(lang);
    return scientificProfiles.map((profile) => localizeProfile(profile, locale));
  }
}

@Module({
  controllers: [ScienceController]
})
export class ScienceModule {}
