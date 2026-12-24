import QRCode from "qrcode";
import path from "path";
import fs from "fs/promises";
import { v4 as uuidv4 } from "uuid";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "./uploads";
const APP_URL = (process.env.APP_URL ?? "http://localhost:5173").replace(/\/+$/, "");

const QR_OPTIONS = { width: 512, margin: 2, color: { dark: "#1e1b4b", light: "#ffffff" } };

/** Renders a QR image for a URL without touching disk (used when no stored PNG exists, e.g. seeded codes). */
export function qrDataUrlFor(publicUrl: string): Promise<string> {
  return QRCode.toDataURL(publicUrl, QR_OPTIONS);
}

/** The URL a freshly generated code would carry; differs from the stored one after APP_URL changes. */
export function publicUrlFor(uniquePublicId: string): string {
  return `${APP_URL}/a/${uniquePublicId}`;
}

export async function generateQRCode(
  uniquePublicId: string
): Promise<{ qrImagePath: string; publicUrl: string; dataUrl: string }> {
  const publicUrl = publicUrlFor(uniquePublicId);
  const qrDir = path.join(path.resolve(UPLOAD_DIR), "qr");
  await fs.mkdir(qrDir, { recursive: true });

  const filename = `qr-${uuidv4()}.png`;
  const filePath = path.join(qrDir, filename);

  const dataUrl = await qrDataUrlFor(publicUrl);

  const base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
  await fs.writeFile(filePath, Buffer.from(base64Data, "base64"));

  return {
    qrImagePath: `qr/${filename}`,
    publicUrl,
    dataUrl,
  };
}
