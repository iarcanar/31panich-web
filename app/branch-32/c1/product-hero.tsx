"use client"

import { useId, useState, type ReactNode } from "react"
import h from "./product-hero.module.css"

// Digits from 32PANICH/assets/logo/32-logo-white-gray.svg
const digits = [
  "M230 552 C236 468 313 406 423 406 C530 406 606 455 606 535 C606 580 577 618 530 636 C580 651 614 692 614 746 C614 832 537 885 414 885 C299 885 223 831 220 725 H355 C357 755 377 774 410 774 C443 774 465 756 465 729 C465 703 443 688 409 688 H349 V589 H410 C443 589 463 574 463 550 C463 525 443 513 414 513 C385 513 367 527 363 552 Z",
  "M629 571 C630 475 706 405 818 405 C929 405 1004 462 1004 550 C1004 626 951 681 888 722 L837 760 H1017 V873 H629 V787 L807 630 C838 603 859 580 859 553 C859 527 840 513 812 513 C780 513 760 535 758 571 Z",
]

function EmptyMark() {
  const id = useId().replace(/:/g, "")
  const ref = (name: string) => `url(#${id}${name})`
  const paths = digits.map((d) => <path key={d} d={d} />)
  return (
    <svg className={h.mark} viewBox="70 70 1140 1140" aria-hidden="true">
      <defs>
        <radialGradient id={id + "disc"} cx="36%" cy="27%" r="82%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset=".5" stopColor="#e3e5e9" />
          <stop offset="1" stopColor="#8c9099" />
        </radialGradient>
        <radialGradient id={id + "rim"} cx="50%" cy="50%" r="50%">
          <stop offset=".82" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".28" />
        </radialGradient>
        <linearGradient id={id + "ink"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#40434b" />
          <stop offset="1" stopColor="#1b1c21" />
        </linearGradient>
        <linearGradient id={id + "gloss"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".7" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <filter id={id + "blur"}><feGaussianBlur stdDeviation="7" /></filter>
      </defs>
      <circle cx="640" cy="640" r="560" fill={ref("disc")} />
      <circle cx="640" cy="640" r="560" fill={ref("rim")} />
      <ellipse cx="560" cy="300" rx="330" ry="170" fill={ref("gloss")} opacity=".55" />
      <g transform="translate(22 -5)">
        <g transform="translate(-4 -6)" fill="#000" opacity=".3" filter={ref("blur")}>{paths}</g>
        <g transform="translate(0 7)" fill="#fff" opacity=".85">{paths}</g>
        <g fill={ref("ink")}>{paths}</g>
      </g>
    </svg>
  )
}

export default function ProductHero({ photo, children }: { photo?: string; children: ReactNode }) {
  const [failed, setFailed] = useState("")
  const show = !!photo && failed !== photo
  return (
    <div className={h.hero}>
      <div className={h.frame}>
        {show ? <img src={photo} alt="" onError={() => setFailed(photo)} /> : <>
          <EmptyMark />
          <span className={h.empty}>ยังไม่มีรูปสินค้า</span>
        </>}
      </div>
      <div className={h.name}>{children}</div>
    </div>
  )
}

export const heroTitle = h.title
