"use client"

import { useEffect, useRef } from "react"

function playClick(context: AudioContext) {
  const now = context.currentTime
  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = "triangle"
  oscillator.frequency.setValueAtTime(850, now)
  oscillator.frequency.exponentialRampToValueAtTime(390, now + 0.026)
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(0.07, now + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.034)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.onended = () => {
    oscillator.disconnect()
    gain.disconnect()
  }
  oscillator.start(now)
  oscillator.stop(now + 0.036)
}

export function useCheckoutButtonSound() {
  const audio = useRef<AudioContext>(null)
  const unlocking = useRef(false)

  useEffect(() => () => {
    const context = audio.current
    audio.current = null
    if (context && context.state !== "closed") void context.close().catch(() => {})
  }, [])

  return function playButtonSound() {
    try {
      if (typeof AudioContext === "undefined") return
      const context = audio.current ??= new AudioContext()
      if (context.state === "running") {
        playClick(context)
      } else if (!unlocking.current) {
        unlocking.current = true
        void context.resume().then(() => {
          if (audio.current === context && context.state === "running") playClick(context)
        }).catch(() => {}).finally(() => { unlocking.current = false })
      }
    } catch {
      // Audio availability must not interrupt the calculator.
    }
  }
}
