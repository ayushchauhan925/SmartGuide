import { Router } from "express";
import QRCode from "qrcode";
import { prisma } from "../lib/prisma.js";
import { UserRole } from "@prisma/client";
import { apiError, getIp, query, requireAuth } from "../lib/http.js";
import { generateQRCode, publicUrlFor } from "../lib/qr.js";
import { storage } from "../lib/storage.js";
import { logAuditEvent } from "../lib/audit.js";

export const qrCodesRouter = Router();

qrCodesRouter.get("/", requireAuth(), async (_req, res) => {
  try {
    const qrCodes = await prisma.qrCode.findMany({
      include: { artefact: { select: { title: true, uniquePublicId: true, status: true } } },
      orderBy: { createdAt: "desc" },
    });
    // "outdated": the code's link no longer matches APP_URL (e.g. localhost, or an old Wi-Fi IP).
    res.json({
      qrCodes: qrCodes.map((q) => ({ ...q, outdated: q.publicUrl !== publicUrlFor(q.artefact.uniquePublicId) })),
    });
  } catch {
    apiError(res, "Failed to fetch QR codes", "INTERNAL_ERROR", 500);
  }
});

/** Re-points every outdated code at the current APP_URL. Printed copies of the old codes must be reprinted. */
qrCodesRouter.post("/regenerate-outdated", requireAuth(UserRole.editor), async (req, res) => {
  const qrCodes = await prisma.qrCode.findMany({ include: { artefact: { select: { uniquePublicId: true } } } });
  const outdated = qrCodes.filter((q) => q.publicUrl !== publicUrlFor(q.artefact.uniquePublicId));

  for (const q of outdated) {
    const { qrImagePath, publicUrl } = await generateQRCode(q.artefact.uniquePublicId);
    await prisma.qrCode.update({ where: { id: q.id }, data: { publicUrl, qrImagePath } });
    if (q.qrImagePath) await storage.delete(q.qrImagePath);
  }

  if (outdated.length) {
    await logAuditEvent({
      userId: req.user!.userId, action: "regenerate_qr_bulk", entityType: "qr_code",
      changes: { count: outdated.length }, ipAddress: getIp(req),
    });
  }
  res.json({ updated: outdated.length, appUrl: publicUrlFor("").replace(/\/a\/$/, "") });
});

/** SVG QR codes for printing. Query: ids=1,2,3 (artefact ids). Omit for all active artefacts. */
qrCodesRouter.get("/sheet", requireAuth(), async (req, res) => {
  const ids = query(req, "ids")?.split(",").map((x) => parseInt(x)).filter(Number.isFinite);

  const artefacts = await prisma.artefact.findMany({
    where: ids?.length ? { id: { in: ids } } : { status: "active" },
    orderBy: { title: "asc" },
    select: { id: true, title: true, uniquePublicId: true, location: { select: { name: true } } },
    take: 500,
  });

  const items = await Promise.all(
    artefacts.map(async (a) => {
      const url = publicUrlFor(a.uniquePublicId);
      const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
      return { id: a.id, title: a.title, location: a.location?.name ?? null, url, svg };
    })
  );
  res.json({ items });
});
