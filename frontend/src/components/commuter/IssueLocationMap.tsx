import { useEffect, useRef } from 'react'
import { AttributionControl, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

setWorkerUrl(workerUrl)

export default function IssueLocationMap({ coordinates, onChange, adjusting }: {
  coordinates: [number, number]
  onChange: (coordinates: [number, number]) => void
  adjusting: boolean
}) {
  const node = useRef<HTMLDivElement>(null)
  const initialCoordinates = useRef(coordinates)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markerRef = useRef<Marker | null>(null)
  const callbackRef = useRef(onChange)
  const adjustingRef = useRef(adjusting)
  useEffect(() => { callbackRef.current = onChange }, [onChange])
  useEffect(() => { adjustingRef.current = adjusting }, [adjusting])

  useEffect(() => {
    if (!node.current) return
    const initial = initialCoordinates.current
    const map = new MapLibreMap({ container: node.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: initial, zoom: 13, attributionControl: false })
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right')
    const pin = document.createElement('div')
    pin.className = 'issue-map-pin'
    pin.setAttribute('aria-label', 'Selected incident location')
    const marker = new Marker({ element: pin, draggable: true, anchor: 'bottom' }).setLngLat(initial).addTo(map)
    markerRef.current = marker
    marker.on('dragend', () => {
      const position = marker.getLngLat()
      callbackRef.current([position.lng, position.lat])
    })
    const mapClick = (event: { lngLat: { lng: number; lat: number } }) => {
      if (!adjustingRef.current) return
      const next: [number, number] = [event.lngLat.lng, event.lngLat.lat]
      marker.setLngLat(next)
      callbackRef.current(next)
    }
    map.on('click', mapClick)
    const resize = new ResizeObserver(() => map.resize())
    resize.observe(node.current)
    return () => {
      resize.disconnect()
      map.off('click', mapClick)
      marker.remove()
      markerRef.current = null
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    markerRef.current?.setLngLat(coordinates)
  }, [coordinates])

  return <div ref={node} className={`issue-map-canvas ${adjusting ? 'is-adjusting' : ''}`} role="application" aria-label="Map for selecting incident location" />
}
