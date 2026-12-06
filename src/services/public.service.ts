import { ClaimStatus, ReportStatus } from "@prisma/client";
import { prisma } from "../prisma";

export interface PublicStats {
  totalReports: number;
  activeReports: number;
  recoveries: number;
  categoriesCount: number;
}

const CACHE_TTL_MS = 60 * 1000;

let cachedStats: { value: PublicStats; expiresAt: number } | null = null;

export class PublicService {
  static clearStatsCache(): void {
    cachedStats = null;
  }

  static async getStats(): Promise<PublicStats> {
    const now = Date.now();
    if (cachedStats && cachedStats.expiresAt > now) {
      return cachedStats.value;
    }

    const [totalReports, activeReports, recoveries, categoriesCount] =
      await Promise.all([
        prisma.itemReport.count({
          where: { status: { not: ReportStatus.REJECTED } },
        }),
        prisma.itemReport.count({
          where: {
            status: {
              in: [
                ReportStatus.ACTIVE,
                ReportStatus.MATCH_FOUND,
                ReportStatus.CLAIM_PENDING,
              ],
            },
          },
        }),
        prisma.claim.count({
          where: { status: ClaimStatus.COMPLETED },
        }),
        prisma.category.count(),
      ]);

    const value: PublicStats = {
      totalReports,
      activeReports,
      recoveries,
      categoriesCount,
    };
    cachedStats = { value, expiresAt: now + CACHE_TTL_MS };
    return value;
  }
}
