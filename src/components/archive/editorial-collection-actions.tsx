"use client"

import { Pencil, Share2 } from "lucide-react"
import Link from "next/link"
import { useLayoutEffect, useRef, useState } from "react"

import { ArchiveToasts, type ArchiveToast } from "@/components/ui/archive-toasts"

async function copyUrl(url: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url)
      return true
    } catch {
      // Clipboard API can be unavailable on insecure origins or denied by permissions.
    }
  }

  const textarea = document.createElement("textarea")
  textarea.value = url
  textarea.readOnly = true
  textarea.setAttribute("aria-hidden", "true")
  textarea.style.position = "fixed"
  textarea.style.left = "-9999px"
  document.body.appendChild(textarea)
  textarea.select()

  try {
    return document.execCommand("copy")
  } finally {
    document.body.removeChild(textarea)
  }
}

const actionClassName = "grid size-9 place-items-center rounded-md border border-stone-300/80 bg-stone-50/95 text-stone-700 transition-colors hover:border-stone-950 hover:text-stone-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950"

export function EditorialCollectionActions({
  canEdit,
  slug,
  title,
}: {
  canEdit: boolean
  slug: string
  title: string
}) {
  const actionsRef = useRef<HTMLDivElement>(null)
  const [toastMessages, setToastMessages] = useState<ArchiveToast[]>([])

  useLayoutEffect(() => {
    const actions = actionsRef.current
    const heading = actions?.parentElement?.querySelector("h1")
    if (!actions || !heading) return

    const alignToBaseline = () => {
      actions.style.translate = ""
      const probe = document.createElement("span")
      probe.style.cssText = "display:inline-block;width:1px;height:0;overflow:hidden;vertical-align:baseline"
      heading.insertBefore(probe, heading.firstChild)
      const baseline = probe.getBoundingClientRect().top
      probe.remove()
      const delta = baseline - actions.getBoundingClientRect().bottom
      actions.style.translate = `0 ${delta}px`
    }

    alignToBaseline()
    const observer = new ResizeObserver(alignToBaseline)
    observer.observe(heading)
    void document.fonts?.ready.then(alignToBaseline)
    return () => observer.disconnect()
  }, [title])

  async function shareCollection() {
    const shareData = {
      title,
      text: `Подборка «${title}»`,
      url: window.location.href,
    }

    if (navigator.share) {
      try {
        await navigator.share(shareData)
        return
      } catch (error) {
        if (error && typeof error === "object" && "name" in error && error.name === "AbortError") {
          return
        }
      }
    }

    const copied = await copyUrl(shareData.url)
    setToastMessages([{
      id: `collection-share-${Date.now()}`,
      text: copied ? "Ссылка на подборку скопирована" : "Не удалось скопировать ссылку",
      tone: copied ? "success" : "error",
    }])
  }

  return <>
    <ArchiveToasts messages={toastMessages} />
    <div ref={actionsRef} className="flex shrink-0 gap-2">
      <button
        type="button"
        onClick={shareCollection}
        className={actionClassName}
        aria-label="Поделиться подборкой"
      >
        <Share2 className="size-4" />
      </button>
      {canEdit ? (
        <Link
          href={`/collections/${slug}/edit`}
          className={actionClassName}
          aria-label="Редактировать подборку"
        >
          <Pencil className="size-4" />
        </Link>
      ) : null}
    </div>
  </>
}
