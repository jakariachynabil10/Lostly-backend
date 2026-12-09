import { prisma } from "../prisma";
import { calculateReportSimilarity } from "../utils/similarity";
import {
  defaultImageSimilarityService,
  ImageComparisonResult,
  ImageSimilarityProvider,
} from "./image-similarity.service";
import {
  ClaimStatus,
  MatchStatus,
  ReportType,
  ReportStatus,
  Prisma,
} from "@prisma/client";
import { AuditService } from "./audit.service";

type MatchWithReportSummaries = Prisma.MatchGetPayload<{
  include: {
    lostReport: { select: { id: true; userId: true; itemName: true } };
    foundReport: { select: { id: true; userId: true; itemName: true } };
  };
}>;

async function resolveImageComparison(
  provider: ImageSimilarityProvider,
  lostImageUrl?: string | null,
  foundImageUrl?: string | null,
): Promise<ImageComparisonResult> {
  if (provider.compareWithDetails) {
    return provider.compareWithDetails(lostImageUrl, foundImageUrl);
  }
  const score = await provider.compare(lostImageUrl, foundImageUrl);
  if (score === null) {
    return defaultImageSimilarityService.compareWithDetails(
      lostImageUrl,
      foundImageUrl,
    );
  }
  const clamped = Math.min(1, Math.max(0, score));
  return {
    score: clamped,
    matched: clamped >= 0.7,
    details: "Image similarity provider score",
  };
}

export class MatchingService {
  static async runMatchingForReport(
    reportId: string,
    minimumScoreToStore = 60,
    imageSimilarity: ImageSimilarityProvider = defaultImageSimilarityService,
  ) {
    const report = await prisma.itemReport.findUnique({
      where: { id: reportId },
      include: { category: true },
    });

    if (
      !report ||
      report.status === ReportStatus.REJECTED ||
      report.status === ReportStatus.RESOLVED ||
      report.status === ReportStatus.CLOSED
    ) {
      return [];
    }

    const oppositeType =
      report.type === ReportType.LOST ? ReportType.FOUND : ReportType.LOST;

    // Fetch only the newest 500 eligible opposite reports.
    const candidates = await prisma.itemReport.findMany({
      where: {
        type: oppositeType,
        status: ReportStatus.ACTIVE,
        userId: { not: report.userId },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
      include: {
        category: true,
        user: {
          select: { id: true, name: true },
        },
      },
    });

    const newMatches: MatchWithReportSummaries[] = [];

    for (const candidate of candidates) {
      const lostReport = report.type === ReportType.LOST ? report : candidate;
      const foundReport = report.type === ReportType.FOUND ? report : candidate;

      const imageComparison = await resolveImageComparison(
        imageSimilarity,
        lostReport.imageUrl,
        foundReport.imageUrl,
      );

      const result = calculateReportSimilarity(
        {
          itemName: lostReport.itemName,
          categoryId: lostReport.categoryId,
          categoryName: lostReport.category.name,
          brand: lostReport.brand,
          color: lostReport.color,
          description: lostReport.description,
          identifyingFeatures: lostReport.identifyingFeatures,
          location: lostReport.location,
          date: lostReport.date,
          imageUrl: lostReport.imageUrl,
        },
        {
          itemName: foundReport.itemName,
          categoryId: foundReport.categoryId,
          categoryName: foundReport.category.name,
          brand: foundReport.brand,
          color: foundReport.color,
          description: foundReport.description,
          identifyingFeatures: foundReport.identifyingFeatures,
          location: foundReport.location,
          date: foundReport.date,
          imageUrl: foundReport.imageUrl,
        },
        { imageComparison },
      );

      // Threshold: >= 60% is considered a possible/strong match
      if (result.similarityScore >= minimumScoreToStore) {
        const existingMatch = await prisma.match.findUnique({
          where: {
            lostReportId_foundReportId: {
              lostReportId: lostReport.id,
              foundReportId: foundReport.id,
            },
          },
          select: { id: true },
        });
        const savedMatch = await prisma.match.upsert({
          where: {
            lostReportId_foundReportId: {
              lostReportId: lostReport.id,
              foundReportId: foundReport.id,
            },
          },
          update: {
            similarityScore: result.similarityScore,
            matchingFactors: result.matchingFactors as any,
          },
          create: {
            lostReportId: lostReport.id,
            foundReportId: foundReport.id,
            similarityScore: result.similarityScore,
            matchingFactors: result.matchingFactors as any,
          },
          include: {
            lostReport: { select: { id: true, userId: true, itemName: true } },
            foundReport: { select: { id: true, userId: true, itemName: true } },
          },
        });

        if (!existingMatch) {
          await AuditService.logSafely({
            actorId: report.userId,
            action: "MATCH_CREATED",
            targetType: "MATCH",
            targetId: savedMatch.id,
            description: "Match created",
            metadata: {
              lostReportId: lostReport.id,
              foundReportId: foundReport.id,
            },
          });
        }

        // Update status of reports if still ACTIVE
        if (lostReport.status === ReportStatus.ACTIVE) {
          await prisma.itemReport.update({
            where: { id: lostReport.id },
            data: { status: ReportStatus.MATCH_FOUND },
          });
        }
        if (foundReport.status === ReportStatus.ACTIVE) {
          await prisma.itemReport.update({
            where: { id: foundReport.id },
            data: { status: ReportStatus.MATCH_FOUND },
          });
        }

        newMatches.push(savedMatch);
      }
    }

    return newMatches;
  }

  static async getMatchesForReport(reportId: string, userId?: string) {
    const matches = await prisma.match.findMany({
      where: {
        status: MatchStatus.ACTIVE,
        OR: [{ lostReportId: reportId }, { foundReportId: reportId }],
        lostReport: { status: { not: ReportStatus.REJECTED } },
        foundReport: { status: { not: ReportStatus.REJECTED } },
      },
      include: {
        lostReport: {
          include: {
            category: true,
            user: { select: { id: true, name: true } },
          },
        },
        foundReport: {
          include: {
            category: true,
            user: { select: { id: true, name: true } },
          },
        },
        claims: {
          select: { id: true, claimantId: true, finderId: true, status: true },
        },
      },
      orderBy: {
        similarityScore: "desc",
      },
    });

    return matches.map((m) => {
      const isTargetLost = m.lostReportId === reportId;
      const counterpart = isTargetLost ? m.foundReport : m.lostReport;
      const isClaimant = Boolean(userId && m.lostReport.userId === userId);
      const isFinder = Boolean(userId && m.foundReport.userId === userId);
      const activeClaim = isClaimant
        ? m.claims.find(
            (claim) =>
              claim.claimantId === userId &&
                (claim.status === ClaimStatus.PENDING ||
                  claim.status === ClaimStatus.UNDER_REVIEW ||
                  claim.status === ClaimStatus.APPROVED)
          )
        : undefined;

      return {
        id: m.id,
        similarityScore: m.similarityScore,
        matchingFactors: m.matchingFactors,
        createdAt: m.createdAt,
        ...(isClaimant && {
          claim: activeClaim ? { id: activeClaim.id, status: activeClaim.status } : null,
        }),
        ...(isFinder && {
          claimsReceivedCount: m.claims.filter((claim) => claim.finderId === userId).length,
        }),
        counterpartType: counterpart.type,
        counterpart: {
          id: counterpart.id,
          itemName: counterpart.itemName,
          brand: counterpart.brand,
          color: counterpart.color,
          category: counterpart.category,
          location: counterpart.location,
          date: counterpart.date,
          imageUrl: counterpart.imageUrl,
          description: counterpart.description,
          identifyingFeatures: counterpart.identifyingFeatures,
          status: counterpart.status,
          user: counterpart.user,
        },
      };
    });
  }

  static async getUserMatches(userId: string) {
    const matches = await prisma.match.findMany({
      where: {
        status: MatchStatus.ACTIVE,
        OR: [
          { lostReport: { userId, status: { not: ReportStatus.REJECTED } } },
          { foundReport: { userId, status: { not: ReportStatus.REJECTED } } },
        ],
      },
      include: {
        lostReport: {
          include: {
            category: true,
            user: { select: { id: true, name: true } },
          },
        },
        foundReport: {
          include: {
            category: true,
            user: { select: { id: true, name: true } },
          },
        },
        claims: {
          select: { id: true, claimantId: true, finderId: true, status: true },
        },
      },
      orderBy: {
        similarityScore: "desc",
      },
      take: 50,
    });

    return matches.map((m) => {
      const isUserLost = m.lostReport.userId === userId;
      const myItem = isUserLost ? m.lostReport : m.foundReport;
      const matchedItem = isUserLost ? m.foundReport : m.lostReport;
      const activeClaim = isUserLost
        ? m.claims.find(
            (claim) =>
              claim.claimantId === userId &&
                (claim.status === ClaimStatus.PENDING ||
                  claim.status === ClaimStatus.UNDER_REVIEW ||
                  claim.status === ClaimStatus.APPROVED)
          )
        : undefined;

      return {
        id: m.id,
        similarityScore: m.similarityScore,
        matchingFactors: m.matchingFactors,
        createdAt: m.createdAt,
        ...(isUserLost && {
          claim: activeClaim ? { id: activeClaim.id, status: activeClaim.status } : null,
        }),
        ...(!isUserLost && {
          claimsReceivedCount: m.claims.filter((claim) => claim.finderId === userId).length,
        }),
        myItem: {
          id: myItem.id,
          itemName: myItem.itemName,
          type: myItem.type,
          imageUrl: myItem.imageUrl,
          status: myItem.status,
          location: myItem.location,
          date: myItem.date,
        },
        matchedItem: {
          id: matchedItem.id,
          itemName: matchedItem.itemName,
          type: matchedItem.type,
          imageUrl: matchedItem.imageUrl,
          status: matchedItem.status,
          location: matchedItem.location,
          date: matchedItem.date,
          user: matchedItem.user,
        },
      };
    });
  }
}
