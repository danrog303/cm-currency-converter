// Shows the original Euro price in a tooltip when the user hovers (or taps) a converted price.
// The tooltip lives in a shadow root, so Cardmarket styles do not leak into it and the
// content script does not find its Euro text when it looks for prices to convert.

const ORIGINAL_PRICE_ATTRIBUTE = "data-ccc-original-price"
const ORIGINAL_PRICE_SELECTOR = `[${ORIGINAL_PRICE_ATTRIBUTE}]`
const TOOLTIP_HOST_ID = "ccc-original-price-tooltip"
const PRICE_STYLE_ID = "ccc-original-price-style"
const TOOLTIP_GAP_PX = 6
const VIEWPORT_MARGIN_PX = 4

const PRICE_STYLE = `
${ORIGINAL_PRICE_SELECTOR} {
  cursor: help;
  text-decoration: underline dotted;
  text-decoration-skip-ink: none;
  text-underline-offset: 2px;
}
`

const TOOLTIP_STYLE = `
:host {
  all: initial;
  position: fixed;
  top: 0;
  left: 0;
  z-index: 2147483647;
  pointer-events: none;
}

:host([hidden]) {
  display: none;
}

.tooltip {
  padding: 4px 8px;
  border: 1px solid #627793;
  border-radius: 6px;
  background: #111828;
  color: #f5f7ff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
  font: 600 13px/1.4 system-ui, sans-serif;
  white-space: nowrap;
}
`

let tooltipHost: HTMLElement | null = null
let tooltipText: Text | null = null
let activeAnchor: HTMLElement | null = null

const findPriceAnchor = (target: EventTarget | null): HTMLElement | null => {
  if (!(target instanceof Element)) {
    return null
  }

  return target.closest<HTMLElement>(ORIGINAL_PRICE_SELECTOR)
}

const hideTooltip = () => {
  activeAnchor = null
  tooltipHost?.setAttribute("hidden", "")
}

const positionTooltip = (anchor: HTMLElement, host: HTMLElement) => {
  const anchorRect = anchor.getBoundingClientRect()
  const tooltipRect = host.getBoundingClientRect()
  const hasRoomAbove = anchorRect.top - TOOLTIP_GAP_PX - tooltipRect.height >= VIEWPORT_MARGIN_PX
  const top = hasRoomAbove
    ? anchorRect.top - TOOLTIP_GAP_PX - tooltipRect.height
    : anchorRect.bottom + TOOLTIP_GAP_PX

  const centeredLeft = anchorRect.left + (anchorRect.width - tooltipRect.width) / 2
  const maxLeft = window.innerWidth - tooltipRect.width - VIEWPORT_MARGIN_PX
  const left = Math.max(VIEWPORT_MARGIN_PX, Math.min(centeredLeft, maxLeft))

  host.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
}

const showTooltip = (anchor: HTMLElement) => {
  const originalPrice = anchor.getAttribute(ORIGINAL_PRICE_ATTRIBUTE)
  if (!tooltipHost || !tooltipText || !originalPrice) {
    return
  }

  activeAnchor = anchor
  // Changing the text node's value is a characterData mutation, which the price observer ignores.
  tooltipText.nodeValue = originalPrice

  // Measure the tooltip while it is invisible, then move it next to the price.
  tooltipHost.style.visibility = "hidden"
  tooltipHost.removeAttribute("hidden")
  positionTooltip(anchor, tooltipHost)
  tooltipHost.style.visibility = ""
}

const onMouseOver = (event: MouseEvent) => {
  const anchor = findPriceAnchor(event.target)
  if (anchor && anchor !== activeAnchor) {
    showTooltip(anchor)
  }
}

const onMouseOut = (event: MouseEvent) => {
  if (!activeAnchor) {
    return
  }

  const nextTarget = event.relatedTarget
  const staysInsideAnchor = nextTarget instanceof Node && activeAnchor.contains(nextTarget)
  if (!staysInsideAnchor) {
    hideTooltip()
  }
}

const onPointerDown = (event: PointerEvent) => {
  if (activeAnchor && findPriceAnchor(event.target) !== activeAnchor) {
    hideTooltip()
  }
}

const createTooltipHost = (): HTMLElement => {
  const host = document.createElement("div")
  host.id = TOOLTIP_HOST_ID
  host.setAttribute("hidden", "")
  host.setAttribute("role", "tooltip")

  const shadowRoot = host.attachShadow({ mode: "closed" })
  const style = document.createElement("style")
  style.textContent = TOOLTIP_STYLE

  const bubble = document.createElement("div")
  bubble.className = "tooltip"
  tooltipText = document.createTextNode("")
  bubble.append(tooltipText)

  shadowRoot.append(style, bubble)
  return host
}

const injectPriceStyle = () => {
  if (document.getElementById(PRICE_STYLE_ID)) {
    return
  }

  const style = document.createElement("style")
  style.id = PRICE_STYLE_ID
  style.textContent = PRICE_STYLE
  document.head.append(style)
}

// Call before the price observer starts, so adding the tooltip to the page does not trigger it.
export const initializeOriginalPriceTooltip = () => {
  if (tooltipHost || !document.body) {
    return
  }

  injectPriceStyle()
  tooltipHost = createTooltipHost()
  document.body.append(tooltipHost)

  const passiveListenerOptions: AddEventListenerOptions = { passive: true }
  const passiveCaptureOptions: AddEventListenerOptions = { capture: true, passive: true }
  document.addEventListener("mouseover", onMouseOver, passiveListenerOptions)
  document.addEventListener("mouseout", onMouseOut, passiveListenerOptions)
  document.addEventListener("pointerdown", onPointerDown, passiveCaptureOptions)
  window.addEventListener("scroll", hideTooltip, passiveCaptureOptions)
  window.addEventListener("resize", hideTooltip, passiveListenerOptions)
}

// The page may replace a hovered price without firing mouseout, so drop a stale tooltip.
export const hideTooltipIfAnchorDetached = () => {
  if (activeAnchor && !activeAnchor.isConnected) {
    hideTooltip()
  }
}

export const createConvertedPriceElement = (
  convertedPrice: string,
  originalEuroPrice: string
): HTMLSpanElement => {
  const priceElement = document.createElement("span")
  priceElement.setAttribute(ORIGINAL_PRICE_ATTRIBUTE, originalEuroPrice)
  priceElement.textContent = convertedPrice
  return priceElement
}
