import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as Cesium from 'cesium'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import type { VizPayload } from '../types'
import { FORM_DIMS } from '../util'

export interface CesiumHandle {
  jumpTo: (seconds: number) => void
}

const BOX_SCALE = 30000 // the real spacecraft is ~30 cm; scale it up so it can be seen from orbit distances

/** 3D/2D playback of a run. Works with no Cesium ion account (bundled Natural Earth imagery, plain ellipsoid). */
const CesiumView = forwardRef<CesiumHandle, { viz: VizPayload }>(function CesiumView({ viz }, ref) {
  const container = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<Cesium.Viewer | null>(null)
  const startRef = useRef<Cesium.JulianDate | null>(null)
  const satRef = useRef<Cesium.Entity | null>(null)
  const [follow, setFollow] = useState(false)
  const [showAxis, setShowAxis] = useState(true)
  const [lighting, setLighting] = useState(false)
  const axisRef = useRef<Cesium.Entity | null>(null)

  useImperativeHandle(ref, () => ({
    jumpTo: (seconds: number) => {
      const v = viewerRef.current
      if (!v || !startRef.current) return
      v.clock.currentTime = Cesium.JulianDate.addSeconds(startRef.current, seconds, new Cesium.JulianDate())
      v.clock.shouldAnimate = true
      container.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    },
  }))

  useEffect(() => {
    if (!container.current) return
    const viewer = new Cesium.Viewer(container.current, {
      baseLayer: Cesium.ImageryLayer.fromProviderAsync(
        Cesium.TileMapServiceImageryProvider.fromUrl(Cesium.buildModuleUrl('Assets/Textures/NaturalEarthII')),
        {},
      ),
      baseLayerPicker: false,
      geocoder: false,
      homeButton: true,
      sceneModePicker: true,
      navigationHelpButton: false,
      timeline: true,
      animation: true,
      fullscreenButton: true,
      infoBox: false,
      selectionIndicator: true,
      showRenderLoopErrors: false,
    })
    // A transient WebGL error stops Cesium's render loop; log it and restart a few times instead of freezing.
    let restarts = 0
    viewer.scene.renderError.addEventListener((_scene, err) => {
      console.warn('Cesium render error', err)
      if (restarts++ < 5) setTimeout(() => { if (!viewer.isDestroyed()) viewer.useDefaultRenderLoop = true }, 300)
    })
    viewer.scene.globe.enableLighting = false
    viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#0b1a2e')
    viewerRef.current = viewer

    const start = Cesium.JulianDate.fromIso8601(viz.start_utc)
    startRef.current = start
    const times = viz.t_s.map((s) => Cesium.JulianDate.addSeconds(start, s, new Cesium.JulianDate()))
    const stop = times[times.length - 1]

    const position = new Cesium.SampledPositionProperty(Cesium.ReferenceFrame.FIXED)
    position.setInterpolationOptions({
      interpolationDegree: 5,
      interpolationAlgorithm: Cesium.LagrangePolynomialApproximation,
    })
    position.addSamples(times, viz.ecef_m.map((p) => new Cesium.Cartesian3(p[0], p[1], p[2])))

    const orientation = new Cesium.SampledProperty(Cesium.Quaternion)
    orientation.addSamples(times, viz.q_xyzw.map((q) => new Cesium.Quaternion(q[0], q[1], q[2], q[3])))

    // point colour follows sunlight (yellow) vs eclipse (blue)
    const sunColor = new Cesium.SampledProperty(Cesium.Color)
    const lit = Cesium.Color.fromCssColorString('#ffd23c')
    const dark = Cesium.Color.fromCssColorString('#3a7bff')
    sunColor.addSamples(times, viz.illumination.map((f) => Cesium.Color.lerp(dark, lit, Math.min(1, Math.max(0, f)), new Cesium.Color())))

    const dims = FORM_DIMS[viz.form_factor] || FORM_DIMS.custom
    const availability = new Cesium.TimeIntervalCollection([new Cesium.TimeInterval({ start, stop })])
    const sat = viewer.entities.add({
      id: 'spacecraft',
      name: viz.name,
      availability,
      position,
      orientation: orientation as unknown as Cesium.Property,
      box: {
        dimensions: new Cesium.Cartesian3(dims[0] * BOX_SCALE, dims[1] * BOX_SCALE, dims[2] * BOX_SCALE),
        material: Cesium.Color.fromCssColorString('#c9d6e3'),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#22303f'),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6.0e6),
      },
      point: { pixelSize: 9, color: sunColor as unknown as Cesium.Property, outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
      label: {
        text: viz.name || 'spacecraft',
        font: '13px Inter, sans-serif',
        pixelOffset: new Cesium.Cartesian2(14, -14),
        fillColor: Cesium.Color.WHITE,
        showBackground: true,
        backgroundColor: Cesium.Color.fromCssColorString('rgba(12,18,28,0.7)'),
      },
      path: {
        leadTime: viz.period_s / 2,
        trailTime: viz.period_s,
        width: 1.6,
        resolution: 30,
        material: Cesium.Color.fromCssColorString('#ffd23c').withAlpha(0.75),
      },
    })
    satRef.current = sat

    // pointing-axis arrow (~800 km)
    const axisB = Cesium.Cartesian3.normalize(
      new Cesium.Cartesian3(viz.pointing_axis_body[0], viz.pointing_axis_body[1], viz.pointing_axis_body[2]),
      new Cesium.Cartesian3(),
    )
    const scratchM = new Cesium.Matrix3()
    const axisEntity = viewer.entities.add({
      id: 'pointing-axis',
      availability,
      polyline: {
        positions: new Cesium.CallbackProperty((time) => {
          const p = position.getValue(time as Cesium.JulianDate)
          const q = orientation.getValue(time as Cesium.JulianDate) as Cesium.Quaternion | undefined
          if (!p || !q) return []
          const m = Cesium.Matrix3.fromQuaternion(q, scratchM)
          const dir = Cesium.Matrix3.multiplyByVector(m, axisB, new Cesium.Cartesian3())
          const end = Cesium.Cartesian3.add(p, Cesium.Cartesian3.multiplyByScalar(dir, 800e3, dir), new Cesium.Cartesian3())
          return [p, end]
        }, false),
        width: 10,
        arcType: Cesium.ArcType.NONE,
        material: new Cesium.PolylineArrowMaterialProperty(Cesium.Color.fromCssColorString('#ff5d8f')),
      },
    })
    axisRef.current = axisEntity

    // ground stations + access lines during passes
    for (const tg of viz.targets ?? []) {
      viewer.entities.add({
        id: `target/${tg.name}`,
        name: tg.name,
        position: Cesium.Cartesian3.fromDegrees(tg.lon_deg, tg.lat_deg, tg.alt_m),
        point: { pixelSize: 7, color: Cesium.Color.fromCssColorString('#f8961e'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
        label: {
          text: tg.name,
          font: '11px Inter, sans-serif',
          pixelOffset: new Cesium.Cartesian2(10, -10),
          fillColor: Cesium.Color.fromCssColorString('#ffd6a5'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('rgba(12,18,28,0.6)'),
        },
      })
    }

    for (const st of viz.stations) {
      const stPos = Cesium.Cartesian3.fromDegrees(st.lon_deg, st.lat_deg, st.alt_m)
      viewer.entities.add({
        id: `station/${st.name}`,
        name: st.name,
        position: stPos,
        point: { pixelSize: 8, color: Cesium.Color.fromCssColorString('#4cc9f0'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
        label: {
          text: st.name,
          font: '12px Inter, sans-serif',
          pixelOffset: new Cesium.Cartesian2(10, 12),
          fillColor: Cesium.Color.fromCssColorString('#bde9ff'),
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('rgba(12,18,28,0.6)'),
        },
      })
      const ivals = viz.passes
        .filter((p) => p.station === st.name && p.kind !== 'target' && !p.unavailable)
        .map((p) => new Cesium.TimeInterval({
          start: Cesium.JulianDate.addSeconds(start, p.aos_s, new Cesium.JulianDate()),
          stop: Cesium.JulianDate.addSeconds(start, p.los_s, new Cesium.JulianDate()),
        }))
      if (ivals.length) {
        viewer.entities.add({
          id: `link/${st.name}`,
          availability: new Cesium.TimeIntervalCollection(ivals),
          polyline: {
            positions: new Cesium.CallbackProperty((time) => {
              const p = position.getValue(time as Cesium.JulianDate)
              return p ? [stPos, p] : []
            }, false),
            width: 2.5,
            arcType: Cesium.ArcType.NONE,
            material: new Cesium.PolylineGlowMaterialProperty({ color: Cesium.Color.fromCssColorString('#5dff8a'), glowPower: 0.25 }),
          },
        })
      }
    }

    viewer.clock.startTime = start.clone()
    viewer.clock.stopTime = stop.clone()
    viewer.clock.currentTime = start.clone()
    viewer.clock.clockRange = Cesium.ClockRange.LOOP_STOP
    viewer.clock.multiplier = 60
    viewer.clock.shouldAnimate = true
    viewer.timeline?.zoomTo(start, stop)
    viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-60, 25, 2.6e7) })

    return () => {
      viewerRef.current = null
      if (!viewer.isDestroyed()) viewer.destroy()
    }
  }, [viz])

  useEffect(() => {
    const v = viewerRef.current
    if (!v) return
    v.trackedEntity = follow && satRef.current ? satRef.current : undefined
    if (!follow) v.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-60, 25, 2.6e7) })
  }, [follow, viz])

  useEffect(() => {
    if (axisRef.current) axisRef.current.show = showAxis
  }, [showAxis, viz])

  useEffect(() => {
    const v = viewerRef.current
    if (v && !v.isDestroyed()) v.scene.globe.enableLighting = lighting
  }, [lighting, viz])

  return (
    <div className="cesium-wrap">
      <div className="cesium-toolbar">
        <label><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow spacecraft</label>
        <label><input type="checkbox" checked={showAxis} onChange={(e) => setShowAxis(e.target.checked)} /> Pointing axis</label>
        <label><input type="checkbox" checked={lighting} onChange={(e) => setLighting(e.target.checked)} /> Day/night shading</label>
        <span className="legend-dot" style={{ background: '#ffd23c' }} /> sunlit
        <span className="legend-dot" style={{ background: '#3a7bff' }} /> eclipse
        <span className="legend-dot" style={{ background: '#5dff8a' }} /> ground contact
        <span className="legend-dot" style={{ background: '#f8961e' }} /> imaging target
        <span className="muted small">Box is scaled ×{BOX_SCALE.toLocaleString()} so it is visible. Use the globe/map button for the 2D ground track.</span>
      </div>
      <div ref={container} className="cesium-container" />
    </div>
  )
})

export default CesiumView
