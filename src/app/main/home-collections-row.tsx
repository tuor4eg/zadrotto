"use client"

import { Children, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

const MOBILE_COLLECTION_LIMIT = 5
const CATALOG_GAP = 20

export function catalogCollectionCardWidth(layoutWidth: number, viewportWidth = layoutWidth) {
  const pagePadding = viewportWidth >= 1024 ? 56 : viewportWidth >= 640 ? 40 : 24
  const containerWidth = Math.min(1480, Math.max(0, layoutWidth - pagePadding))
  const panelBorder = 2
  const panelPadding = viewportWidth >= 640 ? 48 : 32
  const columns = viewportWidth >= 1024 ? 3 : viewportWidth >= 640 ? 2 : 1
  return (containerWidth - panelBorder - panelPadding - CATALOG_GAP * (columns - 1)) / columns
}

export function HomeCollectionsRow({ children }: { children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [capacity, setCapacity] = useState(3)
  const [cardWidth, setCardWidth] = useState<number | null>(null)
  const cards = Children.toArray(children)

  useEffect(() => {
    const row = rowRef.current
    if (!row) return
    const update = () => {
      const width = row.clientWidth
      const nextCardWidth = catalogCollectionCardWidth(document.documentElement.clientWidth, window.innerWidth)
      setCardWidth(nextCardWidth)
      setCapacity(Math.max(1, Math.floor((width + CATALOG_GAP) / (nextCardWidth + CATALOG_GAP))))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(row)
    window.addEventListener("resize", update)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [])

  return <div
    ref={rowRef}
    className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:thin] [scrollbar-color:rgba(168,162,158,.45)_transparent] lg:gap-5 lg:overflow-hidden"
    style={cardWidth ? { "--home-collection-card-width": `${cardWidth}px` } as CSSProperties : undefined}
  >
    {cards.map((card, index) => <div
      key={index}
      className={`min-w-0 shrink-0 lg:w-(--home-collection-card-width,calc((min(100vw-3.5rem,1480px)-2px-3rem-2.5rem)/3)) ${index >= MOBILE_COLLECTION_LIMIT ? "max-lg:hidden" : ""} ${index >= capacity ? "lg:hidden" : ""}`}
    >{card}</div>)}
  </div>
}
