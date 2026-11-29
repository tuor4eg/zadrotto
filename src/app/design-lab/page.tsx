import type { Metadata } from "next";

import { DesignLab } from "./design-lab";

export const metadata: Metadata = {
  title: "Лаборатория дизайна",
  robots: { index: false, follow: false },
};

export default function DesignLabPage() {
  return <DesignLab />;
}
