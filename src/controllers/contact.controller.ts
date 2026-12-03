import { NextFunction, Request, Response } from "express";
import { ContactService } from "../services/contact.service";

export class ContactController {
  static async submit(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ContactService.send(req.body);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
}
