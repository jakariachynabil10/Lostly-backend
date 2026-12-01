import { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../src/prisma";

const staffOptionsSchema = z.object({
  role: z.enum([UserRole.ADMIN, UserRole.MODERATOR]),
  email: z.string().email(),
  name: z.string().trim().min(2),
});

function parseArguments() {
  const values: Record<string, string> = {};
  for (const arg of process.argv.slice(2)) {
    const match = /^--(role|email|name)=(.*)$/.exec(arg);
    if (!match) {
      throw new Error("Usage: npm run staff:create -- --role=ADMIN --email=... --name=...");
    }
    values[match[1]] = match[2];
  }
  return staffOptionsSchema.parse(values);
}

function promptPassword(): Promise<string> {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) {
    throw new Error("Set STAFF_PASSWORD or run this command in an interactive terminal.");
  }

  return new Promise((resolve, reject) => {
    let password = "";
    const input = process.stdin;

    const finish = (error?: Error) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(password);
    };

    const onData = (chunk: Buffer | string) => {
      for (const character of chunk.toString()) {
        if (character === "\u0003") {
          finish(new Error("Password prompt cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u0008" || character === "\u007f") {
          password = password.slice(0, -1);
        } else {
          password += character;
        }
      }
    };

    process.stdout.write("Password: ");
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}

async function main() {
  const options = parseArguments();
  const password = process.env.STAFF_PASSWORD ?? (await promptPassword());
  if (password.length < 6) {
    throw new Error("Staff password must be at least 6 characters.");
  }

  const hashedPassword = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: {
      name: options.name,
      email: options.email.toLowerCase().trim(),
      password: hashedPassword,
      role: options.role,
      emailVerifiedAt: new Date(),
    },
    select: { id: true, name: true, email: true, role: true },
  });

  console.log(`Created verified ${user.role} account ${user.email} (${user.id}).`);
}

main()
  .catch((error: unknown) => {
    console.error("Could not create staff account:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
