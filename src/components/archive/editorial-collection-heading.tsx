import type { ReactNode } from "react"

import { cn } from "@/lib/common/utils"

export function EditorialCollectionHeading({
  as: Tag = "h2",
  children,
  className,
}: {
  as?: "h1" | "h2"
  children: ReactNode
  className?: string
}) {
  return <Tag className={cn(
    "media-carrier-font-pc-steam leading-tight text-stone-950",
    Tag === "h1" ? "text-4xl sm:text-5xl" : "text-3xl sm:text-4xl",
    className,
  )}>{children}</Tag>
}
