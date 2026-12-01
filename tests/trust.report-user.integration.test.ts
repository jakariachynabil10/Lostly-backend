import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ClaimStatus, ReportType } from "@prisma/client";
import { app } from "../src/app";
import { prisma } from "../src/prisma";
import { hashPassword } from "../src/utils/password";
import { signAccessToken } from "../src/utils/jwt";

describe("POST /api/users/:id/report duplicate handling (HTTP)", () => {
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

  it("returns 409 on sequential duplicate and one 201 + one 409 on concurrent duplicates", async () => {
    const password = await hashPassword("Fix3b-Test-Pass-2026!");
    const reporter1 = await prisma.user.create({
      data: {
        name: "Fix3B Reporter 1",
        email: `fix3b+rep1-${suffix}@example.test`,
        password,
        emailVerifiedAt: new Date(),
      },
    });
    const reporter2 = await prisma.user.create({
      data: {
        name: "Fix3B Reporter 2",
        email: `fix3b+rep2-${suffix}@example.test`,
        password,
        emailVerifiedAt: new Date(),
      },
    });
    const reported = await prisma.user.create({
      data: {
        name: "Fix3B Reported",
        email: `fix3b+reported-${suffix}@example.test`,
        password,
        emailVerifiedAt: new Date(),
      },
    });
    createdUserIds.push(reporter1.id, reporter2.id, reported.id);

    const category = await prisma.category.create({
      data: { name: `fix3b-cat-rep-${suffix}` },
    });
    createdCategoryIds.push(category.id);

    const foundReport = await prisma.itemReport.create({
      data: {
        userId: reported.id,
        type: ReportType.FOUND,
        categoryId: category.id,
        itemName: "Keys",
        description: "Car keys",
        location: "Gate",
        date: new Date(),
      },
    });
    const lost1 = await prisma.itemReport.create({
      data: {
        userId: reporter1.id,
        type: ReportType.LOST,
        categoryId: category.id,
        itemName: "Keys",
        description: "My keys",
        location: "Gate",
        date: new Date(),
      },
    });
    const lost2 = await prisma.itemReport.create({
      data: {
        userId: reporter2.id,
        type: ReportType.LOST,
        categoryId: category.id,
        itemName: "Keys",
        description: "My keys too",
        location: "Gate",
        date: new Date(),
      },
    });

    const match1 = await prisma.match.create({
      data: {
        lostReportId: lost1.id,
        foundReportId: foundReport.id,
        similarityScore: 0.9,
        matchingFactors: [],
      },
    });
    const match2 = await prisma.match.create({
      data: {
        lostReportId: lost2.id,
        foundReportId: foundReport.id,
        similarityScore: 0.9,
        matchingFactors: [],
      },
    });

    const claim1 = await prisma.claim.create({
      data: {
        matchId: match1.id,
        claimantId: reporter1.id,
        finderId: reported.id,
        status: ClaimStatus.PENDING,
      },
    });
    const claim2 = await prisma.claim.create({
      data: {
        matchId: match2.id,
        claimantId: reporter2.id,
        finderId: reported.id,
        status: ClaimStatus.PENDING,
      },
    });

    const token1 = signAccessToken({
      userId: reporter1.id,
      email: reporter1.email,
      role: reporter1.role,
    });
    const token2 = signAccessToken({
      userId: reporter2.id,
      email: reporter2.email,
      role: reporter2.role,
    });

    // Sequential duplicate check
    const first = await request(app)
      .post(`/api/users/${reported.id}/report`)
      .set("Authorization", `Bearer ${token1}`)
      .send({
        claimId: claim1.id,
        reason: "Suspicious behavior",
        details: "Asked for fee",
      });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/users/${reported.id}/report`)
      .set("Authorization", `Bearer ${token1}`)
      .send({
        claimId: claim1.id,
        reason: "Suspicious behavior",
        details: "Asked for fee",
      });
    expect(second.status).toBe(409);
    expect(second.body.success).toBe(false);

    // Concurrent identical requests -> one 201, one 409
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/users/${reported.id}/report`)
        .set("Authorization", `Bearer ${token2}`)
        .send({
          claimId: claim2.id,
          reason: "Suspicious behavior",
          details: "Asked for fee",
        }),
      request(app)
        .post(`/api/users/${reported.id}/report`)
        .set("Authorization", `Bearer ${token2}`)
        .send({
          claimId: claim2.id,
          reason: "Suspicious behavior",
          details: "Asked for fee",
        }),
    ]);

    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });
});
