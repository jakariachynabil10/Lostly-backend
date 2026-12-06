import { PrismaClient, ReportType, ReportStatus } from "@prisma/client";
import { MatchingService } from "../src/services/matching.service";
import { hashPassword } from "../src/utils/password";

export const SEED_CATEGORIES = [
  "Electronics",
  "Mobile Phone",
  "Laptop",
  "Tablet",
  "Headphones",
  "Wallet",
  "Bag",
  "Keys",
  "ID Card",
  "Passport",
  "Books",
  "Clothing",
  "Accessories",
  "Other",
];

export interface SeedDependencies {
  prismaClient: PrismaClient;
  runMatching: (reportId: string) => Promise<unknown>;
  nodeEnv: string;
}

export async function seedDatabase(deps?: Partial<SeedDependencies>) {
  const prismaClient = deps?.prismaClient ?? new PrismaClient();
  const runMatching =
    deps?.runMatching ??
    ((reportId: string) => MatchingService.runMatchingForReport(reportId));
  const nodeEnv = deps?.nodeEnv ?? process.env.NODE_ENV ?? "development";

  try {
    console.log("Seeding categories...");
    const categoryMap = new Map<string, string>();

    for (const name of SEED_CATEGORIES) {
      const cat = await prismaClient.category.upsert({
        where: { name },
        update: {},
        create: { name },
      });
      categoryMap.set(name, cat.id);
    }
    console.log(`Seeded ${SEED_CATEGORIES.length} categories.`);

    if (nodeEnv === "production") {
      console.log("Production environment detected: skipping demo users and sample reports.");
      return { categoriesCount: SEED_CATEGORIES.length, demoSeeded: false };
    }

    console.log("Seeding demo users...");
    const hashedPassword = await hashPassword("password123");

    const demoUser = await prismaClient.user.upsert({
      where: { email: "demo@lostly.com" },
      update: { emailVerifiedAt: new Date() },
      create: {
        name: "Alex Rivera",
        email: "demo@lostly.com",
        password: hashedPassword,
        role: "USER",
        trustScore: 90,
        trustStatus: "GOOD",
        accountStatus: "ACTIVE",
        profileImage:
          "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80",
        emailVerifiedAt: new Date(),
      },
    });

    const finderUser = await prismaClient.user.upsert({
      where: { email: "finder@lostly.com" },
      update: { emailVerifiedAt: new Date() },
      create: {
        name: "Sam Finder",
        email: "finder@lostly.com",
        password: hashedPassword,
        role: "USER",
        trustScore: 90,
        trustStatus: "GOOD",
        accountStatus: "ACTIVE",
        profileImage:
          "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80",
        emailVerifiedAt: new Date(),
      },
    });
    console.log("Seeded demo users.");

    const existingCount = await prismaClient.itemReport.count();
    if (existingCount === 0) {
      console.log("Seeding sample reports...");

      const lostPhone = await prismaClient.itemReport.create({
        data: {
          userId: demoUser.id,
          type: ReportType.LOST,
          categoryId: categoryMap.get("Mobile Phone")!,
          itemName: "iPhone 15 Pro Max",
          brand: "Apple",
          color: "Titanium Blue",
          location: "Central Library 3rd Floor Study Room",
          date: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
          approximateTime: "3:30 PM",
          imageUrl:
            "https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=600&auto=format&fit=crop&q=80",
          description:
            "Dark blue iPhone 15 Pro Max with a transparent clear case and small sticker on the back. Has critical work contacts.",
          identifyingFeatures:
            "Clear ESR silicone case, faint scratch near lower charging port",
          status: ReportStatus.ACTIVE,
        },
      });

      const foundPhone = await prismaClient.itemReport.create({
        data: {
          userId: finderUser.id,
          type: ReportType.FOUND,
          categoryId: categoryMap.get("Mobile Phone")!,
          itemName: "Apple iPhone 15 Pro",
          brand: "Apple",
          color: "Blue",
          location: "Central Library 3rd Floor Desk 12",
          date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
          approximateTime: "4:00 PM",
          imageUrl:
            "https://images.unsplash.com/photo-1695048133142-1a20484d2569?w=600&auto=format&fit=crop&q=80",
          description:
            "Blue iPhone found left on a study desk after student left. Has clear case, kept safely at reception.",
          identifyingFeatures: "Transparent case, tiny scuff by charging port",
          status: ReportStatus.ACTIVE,
        },
      });

      const lostWallet = await prismaClient.itemReport.create({
        data: {
          userId: demoUser.id,
          type: ReportType.LOST,
          categoryId: categoryMap.get("Wallet")!,
          itemName: "Black Leather Bi-Fold Wallet",
          brand: "Bellroy",
          color: "Black",
          location: "Downtown Coffee Bean & Tea Leaf",
          date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          approximateTime: "11:15 AM",
          imageUrl:
            "https://images.unsplash.com/photo-1627123424574-724758594e93?w=600&auto=format&fit=crop&q=80",
          description:
            "Slim black leather wallet containing driver's license and metro transit pass. Extremely important documents.",
          identifyingFeatures:
            "Embossed small owl logo on corner, MetroCard inside right slot",
          status: ReportStatus.ACTIVE,
        },
      });

      const foundWallet = await prismaClient.itemReport.create({
        data: {
          userId: finderUser.id,
          type: ReportType.FOUND,
          categoryId: categoryMap.get("Wallet")!,
          itemName: "Men's Black Leather Wallet",
          brand: "Bellroy",
          color: "Black",
          location: "Coffee Bean on Main Street Downtown",
          date: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
          approximateTime: "12:00 PM",
          imageUrl:
            "https://images.unsplash.com/photo-1627123424574-724758594e93?w=600&auto=format&fit=crop&q=80",
          description:
            "Found leather wallet dropped under corner couch table. Handed to cafe shift supervisor.",
          identifyingFeatures: "Contains transit card and ID",
          status: ReportStatus.ACTIVE,
        },
      });

      await prismaClient.itemReport.create({
        data: {
          userId: demoUser.id,
          type: ReportType.LOST,
          categoryId: categoryMap.get("Keys")!,
          itemName: "Keyring with Toyota Fob & Red Lanyard",
          brand: "Toyota",
          color: "Silver & Red",
          location: "Metro Blue Line Station",
          date: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
          description:
            "Car key for 2022 RAV4 with house key, gym tag, and red fabric lanyard.",
          status: ReportStatus.ACTIVE,
        },
      });

      await prismaClient.itemReport.create({
        data: {
          userId: finderUser.id,
          type: ReportType.FOUND,
          categoryId: categoryMap.get("Headphones")!,
          itemName: "Sony WH-1000XM5 Noise Cancelling Headphones",
          brand: "Sony",
          color: "Silver",
          location: "University Student Center Lounge",
          date: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
          imageUrl:
            "https://images.unsplash.com/photo-1546435770-a3e426bf472b?w=600&auto=format&fit=crop&q=80",
          description:
            "Found premium headphones in grey zipper hard case left on sofa.",
          identifyingFeatures: "Grey hard zippered case with charging cable",
          status: ReportStatus.ACTIVE,
        },
      });

      console.log("Running matching service for seeded reports...");
      await runMatching(foundPhone.id);
      await runMatching(foundWallet.id);
      await runMatching(lostPhone.id);
      await runMatching(lostWallet.id);
      console.log("Successfully seeded sample reports and computed matches.");
    }

    return { categoriesCount: SEED_CATEGORIES.length, demoSeeded: true };
  } finally {
    if (!deps?.prismaClient) {
      await prismaClient.$disconnect();
    }
  }
}

if (require.main === module) {
  seedDatabase().catch((error) => {
    console.error("Error during database seed:", error);
    process.exit(1);
  });
}
