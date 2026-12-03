import { ENV } from "../config/env";
import { AppError } from "../middleware/error.middleware";
import { sendEmailSafely } from "../utils/email";

const successResponse = {
  success: true,
  message: "Your message has been received.",
  data: {},
};

function contactDeliveryError(): AppError {
  const error: AppError = new Error(
    "Unable to deliver your message. Please try again later.",
  );
  error.statusCode = 503;
  error.code = "EMAIL_DELIVERY_UNAVAILABLE";
  return error;
}

export class ContactService {
  static async send(data: {
    name: string;
    email: string;
    subject: string;
    message: string;
    website?: string;
  }) {
    if (data.website) {
      return successResponse;
    }

    const inbox = ENV.CONTACT_INBOX.trim();
    if (!inbox) {
      if (process.env.NODE_ENV === "production") {
        throw contactDeliveryError();
      }
      console.log("contact inbox not configured");
      return successResponse;
    }

    try {
      await sendEmailSafely({
        to: inbox,
        subject: `Contact form: ${data.subject}`,
        text: `From: ${data.name} <${data.email}>\n\n${data.message}`,
      });
    } catch {
      throw contactDeliveryError();
    }

    return successResponse;
  }
}
