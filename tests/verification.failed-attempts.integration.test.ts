import { afterAll, describe, expect, it } from "vitest";
import {
  ClaimStatus,
  ReportType,
  SuspiciousActivityType,
  VerificationReviewStatus,
} from "@prisma/client";
import { prisma } from "../src/prisma";
import { VerificationService } from "../src/services/verification.service";
import { hashPassword } from "../src/utils/password";

describe("VerificationService.reviewAnswer failed attempts (real service + DB)", () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    if (createdCategoryIds.length > 0) {
      await prisma.category.deleteMany({
        where: { id: { in: createdCategoryIds } },
      });
    }
  });

  it("creates 1 attempt per rejected answer idempotently, keeps count on reversal, and triggers MEDIUM at 4 and HIGH at 8", async () => {
    const password = await hashPassword("Fix3b-Test-Pass-2026!");
    const finder = await prisma.user.create({
      data: {
        name: "Fix3B Finder",
        email: `fix3b+finder-fa-${suffix}@example.test`,
        password,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(finder.id);

    const claimant = await prisma.user.create({
      data: {
        name: "Fix3B Claimant",
        email: `fix3b+claimant-fa-${suffix}@example.test`,
        password,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(claimant.id);

    const category = await prisma.category.create({
      data: { name: `fix3b-cat-fa-${suffix}` },
    });
    createdCategoryIds.push(category.id);

    const lostReport = await prisma.itemReport.create({
      data: {
        userId: claimant.id,
        type: ReportType.LOST,
        categoryId: category.id,
        itemName: "Fix3B Wallet",
        description: "Leather wallet",
        location: "Library",
        date: new Date(),
      },
    });

    const foundReport = await prisma.itemReport.create({
      data: {
        userId: finder.id,
        type: ReportType.FOUND,
        categoryId: category.id,
        itemName: "Fix3B Wallet",
        description: "Leather wallet found",
        location: "Library",
        date: new Date(),
      },
    });

    const match = await prisma.match.create({
      data: {
        lostReportId: lostReport.id,
        foundReportId: foundReport.id,
        similarityScore: 0.9,
        matchingFactors: [],
      },
    });

    const claim = await prisma.claim.create({
      data: {
        matchId: match.id,
        claimantId: claimant.id,
        finderId: finder.id,
        status: ClaimStatus.UNDER_REVIEW,
      },
    });

    const answers = [];
    for (let i = 0; i < 8; i += 1) {
      const q = await prisma.verificationQuestion.create({
        data: { claimId: claim.id, question: `Question ${i + 1}?` },
      });
      const a = await prisma.verificationAnswer.create({
        data: {
          questionId: q.id,
          claimantId: claimant.id,
          answer: `Answer ${i + 1}`,
          reviewStatus: VerificationReviewStatus.PENDING,
        },
      });
      answers.push(a);
    }

    for (let i = 0; i < 3; i += 1) {
      await VerificationService.reviewAnswer(finder.id, answers[i].id, "REJECTED");
    }

    // Idempotency: reviewing same answer to REJECTED twice creates only one row
    await VerificationService.reviewAnswer(finder.id, answers[2].id, "REJECTED");

    expect(
      await prisma.failedVerificationAttempt.count({
        where: { userId: claimant.id },
      }),
    ).toBe(3);

    expect(
      await prisma.suspiciousActivity.findFirst({
        where: {
          userId: claimant.id,
          type: SuspiciousActivityType.REPEATED_FAILED_VERIFICATION,
        },
      }),
    ).toBeNull();

    // 4th rejected answer -> MEDIUM
    await VerificationService.reviewAnswer(finder.id, answers[3].id, "REJECTED");

    const mediumActivity = await prisma.suspiciousActivity.findFirst({
      where: {
        userId: claimant.id,
        type: SuspiciousActivityType.REPEATED_FAILED_VERIFICATION,
      },
    });
    expect(mediumActivity?.riskLevel).toBe("MEDIUM");

    // Reversing a rejected answer keeps FailedVerificationAttempt count accurate
    await VerificationService.reviewAnswer(finder.id, answers[3].id, "ACCEPTED");
    expect(
      await prisma.failedVerificationAttempt.count({
        where: { userId: claimant.id },
      }),
    ).toBe(3);

    // Re-rejecting restores count to 4 and then up to 8 -> HIGH
    await VerificationService.reviewAnswer(finder.id, answers[3].id, "REJECTED");
    for (let i = 4; i < 8; i += 1) {
      await VerificationService.reviewAnswer(finder.id, answers[i].id, "REJECTED");
    }

    expect(
      await prisma.failedVerificationAttempt.count({
        where: { userId: claimant.id },
      }),
    ).toBe(8);

    const highActivity = await prisma.suspiciousActivity.findFirst({
      where: {
        userId: claimant.id,
        type: SuspiciousActivityType.REPEATED_FAILED_VERIFICATION,
      },
    });
    expect(highActivity?.riskLevel).toBe("HIGH");
  }, 20000);
});
