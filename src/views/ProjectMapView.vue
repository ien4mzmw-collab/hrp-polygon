<script setup lang="ts">
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { requestCompanyProjects, requestPartIndex } from '../api/projects'
import { API_SUCCESS_CODE } from '../constants/api'
import type { PartCoordinate, PartItem, ProjectItem } from '../types/project'

const DEFAULT_CENTER: [number, number] = [22.3193, 114.1694]
const DEFAULT_ZOOM = 12
const FLY_TO_ZOOM = 16

interface PartListEntry {
  partUUID: string
  source: 'remote' | 'local'
  sourceId: string
  partName: string
  visible: boolean
  drawable: boolean
  disabledReason: string
  latLngs: [number, number][]
}

const partLayers = new Map<string, L.Layer>()
const partPathLayers = new Map<string, L.Polygon>()
const drawingPointLayers: L.Marker[] = []

const route = useRoute()
const router = useRouter()
const mapRef = ref<HTMLElement | null>(null)
let mapInstance: L.Map | null = null
let partLayerGroup: L.LayerGroup | null = null
let selectedPartLayer: L.Path | null = null
let drawingLayerGroup: L.LayerGroup | null = null
let drawingLineLayer: L.Polyline | null = null
let drawingPolygonLayer: L.Polygon | null = null
let editHandleLayerGroup: L.LayerGroup | null = null

const panelExpanded = ref(true)
const mapInfoExpanded = ref(true)
const partListExpanded = ref(true)
const localPartListExpanded = ref(true)
const selectedPartUUID = ref<string | null>(null)
const partListEntries = ref<PartListEntry[]>([])
const drawingMode = ref(false)
const drawingPoints = ref<[number, number][]>([])
const polygonEditMode = ref(false)
const editingPartUUID = ref<string | null>(null)
const editingVertices = ref<[number, number][]>([])
const selectedEditVertexIndex = ref<number | null>(null)

type EditVertexAction =
  | { type: 'insert'; index: number }
  | { type: 'delete'; index: number; point: [number, number] }

const editVertexHistory = ref<EditVertexAction[]>([])
const renamingLocalPartId = ref<string | null>(null)
const renamingLocalPartName = ref('')
interface PartColorConfig {
  color: string
  fillColor: string
}

const localParts = ref<
  {
    id: string
    name: string
    latLngs: [number, number][]
    visible: boolean
    color?: string
    fillColor?: string
  }[]
>([])
const partColorOverrides = ref<Record<string, PartColorConfig>>({})
const partGeometryOverrides = ref<Record<string, [number, number][]>>({})

const state = reactive({
  loading: false,
  error: '',
  partError: '',
  project: null as ProjectItem | null,
  parts: [] as PartItem[],
  drawablePartCount: 0,
  emptyCoordPartCount: 0,
  farPartCount: 0,
  currentCoords: null as { lat: number; lng: number } | null,
  zoomLevel: DEFAULT_ZOOM,
})

const projectUUID = computed(() => String(route.params.projectUUID ?? ''))

const drawablePartList = computed(() =>
  partListEntries.value.filter((item) => item.source === 'remote' && item.drawable),
)
const localPartEntries = computed(() => partListEntries.value.filter((item) => item.source === 'local'))
const hasDrawableParts = computed(() => drawablePartList.value.length > 0)
const allDrawableVisible = computed(
  () => hasDrawableParts.value && drawablePartList.value.every((item) => item.visible),
)
const hasLocalParts = computed(() => localPartEntries.value.length > 0)
const allLocalVisible = computed(
  () => hasLocalParts.value && localPartEntries.value.every((item) => item.visible),
)
const selectedPolygonPartUUID = computed(() => {
  const partUUID = selectedPartUUID.value
  if (!partUUID || !partPathLayers.has(partUUID)) return null
  return partUUID
})
const selectedPartColors = computed(() => {
  const partUUID = selectedPolygonPartUUID.value
  if (!partUUID) return null
  return getPartColors(partUUID)
})
const selectedLocalPartId = computed(() => {
  const partUUID = selectedPolygonPartUUID.value
  if (!partUUID) return null
  return getLocalPartIdFromUUID(partUUID)
})

const projectCenter = computed<[number, number]>(() => {
  if (!state.project) return DEFAULT_CENTER

  const lat = Number(state.project.latitude)
  const lng = Number(state.project.longitude)

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return DEFAULT_CENTER
  }

  return [lat, lng]
})

const tileUrl = 'https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png'
const MAX_PART_POINT_DISTANCE_KM = 30
const LOCAL_PART_STORAGE_KEY_PREFIX = 'hrp-local-parts'
const PART_COLOR_STORAGE_KEY_PREFIX = 'hrp-part-colors'
const PART_GEOMETRY_STORAGE_KEY_PREFIX = 'hrp-part-geometry'
const DEFAULT_PART_COLOR: PartColorConfig = { color: '#2563eb', fillColor: '#60a5fa' }
const DRAWING_POINT_ICON_HTML = '<span class="drawing-point-handle__dot"></span>'
const createDrawingPointIcon = () =>
  L.divIcon({
    className: 'drawing-point-handle',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    html: DRAWING_POINT_ICON_HTML,
  })
const drawingLineStyle: L.PolylineOptions = {
  color: '#2563eb',
  weight: 2,
  dashArray: '4 4',
}
const drawingPolygonStyle: L.PathOptions = {
  color: '#2563eb',
  weight: 2,
  fillColor: '#60a5fa',
  fillOpacity: 0.2,
  dashArray: '6 4',
}

const getLocalPartIdFromUUID = (partUUID: string) =>
  partUUID.startsWith('local:') ? partUUID.slice('local:'.length) : null

const getLocalPartStorageKey = () => `${LOCAL_PART_STORAGE_KEY_PREFIX}:${projectUUID.value}`
const getPartColorStorageKey = () => `${PART_COLOR_STORAGE_KEY_PREFIX}:${projectUUID.value}`
const getPartGeometryStorageKey = () => `${PART_GEOMETRY_STORAGE_KEY_PREFIX}:${projectUUID.value}`
const nextLocalPartName = () => `本地 Polygon ${localParts.value.length + 1}`

const createVertexIcon = (selected = false) =>
  L.divIcon({
    className: 'polygon-vertex-handle',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    html: `<span class="polygon-vertex-handle__dot${selected ? ' polygon-vertex-handle__dot--selected' : ''}"></span>`,
  })

const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

const getPartColors = (partUUID: string): PartColorConfig => {
  const localPartId = getLocalPartIdFromUUID(partUUID)
  if (localPartId) {
    const localPart = localParts.value.find((item) => item.id === localPartId)
    if (localPart?.color && localPart.fillColor) {
      return { color: localPart.color, fillColor: localPart.fillColor }
    }
    return DEFAULT_PART_COLOR
  }
  return partColorOverrides.value[partUUID] ?? DEFAULT_PART_COLOR
}

const getPolygonStyleForPart = (partUUID: string, selected: boolean): L.PathOptions => {
  const colors = getPartColors(partUUID)
  return {
    color: colors.color,
    fillColor: colors.fillColor,
    weight: selected ? 4 : 2,
    fillOpacity: selected ? 0.55 : 0.35,
  }
}

const destroyMap = () => {
  setDrawingMode(false)
  clearPolygonEditSession()
  partLayerGroup = null
  drawingLayerGroup = null
  drawingLineLayer = null
  drawingPolygonLayer = null
  drawingPointLayers.splice(0, drawingPointLayers.length)
  selectedPartLayer = null
  partListEntries.value = []
  partLayers.clear()
  partPathLayers.clear()
  selectedPartUUID.value = null
  if (mapInstance) {
    mapInstance.remove()
    mapInstance = null
  }
}

const bindPolygonSelect = (polygon: L.Polygon, partUUID: string) => {
  polygon.on('click', (event) => {
    L.DomEvent.stopPropagation(event)
    if (polygonEditMode.value && editingPartUUID.value !== partUUID) {
      cancelPolygonEdit()
    }
    setSelectedPartLayer(polygon, partUUID)
  })
}

const setSelectedPartLayer = (layer: L.Path | null, partUUID: string | null) => {
  if (
    polygonEditMode.value &&
    editingPartUUID.value &&
    partUUID !== editingPartUUID.value
  ) {
    cancelPolygonEdit()
  }
  if (selectedPartLayer && selectedPartLayer !== layer && selectedPartUUID.value) {
    selectedPartLayer.setStyle(getPolygonStyleForPart(selectedPartUUID.value, false))
  }
  selectedPartLayer = layer
  selectedPartUUID.value = partUUID
  if (selectedPartLayer && partUUID) {
    selectedPartLayer.setStyle(getPolygonStyleForPart(partUUID, true))
  }
  if (!partUUID) {
    cancelRenameLocalPart()
  }
}

const persistPartColorOverrides = () => {
  if (!projectUUID.value) return
  localStorage.setItem(getPartColorStorageKey(), JSON.stringify(partColorOverrides.value))
}

const loadPartColorOverrides = () => {
  if (!projectUUID.value) {
    partColorOverrides.value = {}
    return
  }
  const raw = localStorage.getItem(getPartColorStorageKey())
  if (!raw) {
    partColorOverrides.value = {}
    return
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const next: Record<string, PartColorConfig> = {}
    for (const [partUUID, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue
      const color = (value as PartColorConfig).color
      const fillColor = (value as PartColorConfig).fillColor
      if (isHexColor(color) && isHexColor(fillColor)) {
        next[partUUID] = { color, fillColor }
      }
    }
    partColorOverrides.value = next
  } catch {
    partColorOverrides.value = {}
  }
}

const applyPartColor = (partUUID: string, patch: Partial<PartColorConfig>) => {
  const entry = partListEntries.value.find((item) => item.partUUID === partUUID)
  if (!entry) return

  const current = getPartColors(partUUID)
  const next: PartColorConfig = {
    color: patch.color ?? current.color,
    fillColor: patch.fillColor ?? current.fillColor,
  }
  const isLocalPart = entry.source === 'local' || Boolean(getLocalPartIdFromUUID(partUUID))

  if (isLocalPart) {
    const localPartId = entry.sourceId || getLocalPartIdFromUUID(partUUID)
    const localPart = localParts.value.find((item) => item.id === localPartId)
    if (!localPart) return
    localPart.color = next.color
    localPart.fillColor = next.fillColor
    persistLocalParts()
  } else {
    partColorOverrides.value = {
      ...partColorOverrides.value,
      [partUUID]: next,
    }
    persistPartColorOverrides()
  }

  const layer = partPathLayers.get(partUUID)
  if (layer) {
    layer.setStyle(getPolygonStyleForPart(partUUID, selectedPartUUID.value === partUUID))
  }
}

const updateSelectedStrokeColor = (color: string) => {
  const partUUID = selectedPolygonPartUUID.value
  if (!partUUID) return
  applyPartColor(partUUID, { color })
}

const updateSelectedFillColor = (color: string) => {
  const partUUID = selectedPolygonPartUUID.value
  if (!partUUID) return
  applyPartColor(partUUID, { fillColor: color })
}

const parseLatLngs = (value: unknown): [number, number][] => {
  if (!Array.isArray(value)) return []
  return value
    .map((point) => {
      if (!Array.isArray(point) || point.length !== 2) return null
      const lat = Number(point[0])
      const lng = Number(point[1])
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
      return [lat, lng] as [number, number]
    })
    .filter((point): point is [number, number] => Boolean(point))
}

const loadPartGeometryOverrides = () => {
  if (!projectUUID.value) {
    partGeometryOverrides.value = {}
    return
  }
  const raw = localStorage.getItem(getPartGeometryStorageKey())
  if (!raw) {
    partGeometryOverrides.value = {}
    return
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const next: Record<string, [number, number][]> = {}
    for (const [partUUID, value] of Object.entries(parsed)) {
      const latLngs = parseLatLngs(value)
      if (latLngs.length >= 3) {
        next[partUUID] = latLngs
      }
    }
    partGeometryOverrides.value = next
  } catch {
    partGeometryOverrides.value = {}
  }
}

const persistPartGeometryOverrides = () => {
  if (!projectUUID.value) return
  localStorage.setItem(getPartGeometryStorageKey(), JSON.stringify(partGeometryOverrides.value))
}

const persistPartGeometry = (partUUID: string, latLngs: [number, number][]) => {
  const localPartId = getLocalPartIdFromUUID(partUUID)
  if (localPartId) {
    const localPart = localParts.value.find((item) => item.id === localPartId)
    if (!localPart) return
    localPart.latLngs = latLngs.map((point) => [...point])
    persistLocalParts()
    return
  }
  partGeometryOverrides.value = {
    ...partGeometryOverrides.value,
    [partUUID]: latLngs.map((point) => [...point]),
  }
  persistPartGeometryOverrides()
}

const distancePointToSegment = (
  point: [number, number],
  start: [number, number],
  end: [number, number],
) => {
  const dx = end[1] - start[1]
  const dy = end[0] - start[0]
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) {
    return Math.hypot(point[0] - start[0], point[1] - start[1])
  }
  const t = Math.max(
    0,
    Math.min(1, ((point[1] - start[1]) * dx + (point[0] - start[0]) * dy) / lengthSquared),
  )
  const projectedLat = start[0] + t * dy
  const projectedLng = start[1] + t * dx
  return Math.hypot(point[0] - projectedLat, point[1] - projectedLng)
}

/** 在距离点击位置最近的边上插入新顶点，返回插入下标 */
const findVertexInsertIndex = (vertices: [number, number][], point: [number, number]) => {
  if (vertices.length < 2) return vertices.length

  let insertIndex = vertices.length
  let minDistance = Infinity

  for (let i = 0; i < vertices.length; i += 1) {
    const start = vertices[i]
    const end = vertices[(i + 1) % vertices.length]
    const distance = distancePointToSegment(point, start, end)
    if (distance < minDistance) {
      minDistance = distance
      insertIndex = i + 1
    }
  }

  return insertIndex
}

const syncEditingPolygonShape = () => {
  const partUUID = editingPartUUID.value
  if (!partUUID || editingVertices.value.length < 3) return
  const polygon = partPathLayers.get(partUUID)
  if (!polygon) return
  polygon.setLatLngs(editingVertices.value)
  const entry = partListEntries.value.find((item) => item.partUUID === partUUID)
  if (entry) {
    entry.latLngs = editingVertices.value.map((point) => [...point])
  }
}

const rebuildEditHandles = () => {
  if (!mapInstance || !polygonEditMode.value) return
  if (!editHandleLayerGroup) {
    editHandleLayerGroup = L.layerGroup().addTo(mapInstance)
  }
  editHandleLayerGroup.clearLayers()

  editingVertices.value.forEach((point, index) => {
    const selected = selectedEditVertexIndex.value === index
    const marker = L.marker(point, { icon: createVertexIcon(selected), draggable: true })
    marker.on('drag', () => {
      const { lat, lng } = marker.getLatLng()
      editingVertices.value[index] = [lat, lng]
      syncEditingPolygonShape()
    })
    marker.on('dragstart', () => {
      mapInstance?.dragging.disable()
    })
    marker.on('dragend', () => {
      mapInstance?.dragging.enable()
    })
    marker.on('click', (event) => {
      L.DomEvent.stopPropagation(event)
      selectedEditVertexIndex.value = index
      rebuildEditHandles()
    })
    marker.on('dblclick', (event) => {
      L.DomEvent.stopPropagation(event)
      deleteEditVertexAt(index)
    })
    editHandleLayerGroup?.addLayer(marker)
  })

  syncEditingPolygonShape()
}

const clearPolygonEditSession = () => {
  polygonEditMode.value = false
  editingPartUUID.value = null
  editingVertices.value = []
  editVertexHistory.value = []
  selectedEditVertexIndex.value = null
  if (editHandleLayerGroup && mapInstance) {
    editHandleLayerGroup.clearLayers()
    editHandleLayerGroup.removeFrom(mapInstance)
    editHandleLayerGroup = null
  }
  syncMapInteractionCursor()
}

const startPolygonEdit = () => {
  const partUUID = selectedPolygonPartUUID.value
  if (!partUUID || !mapInstance) return
  const entry = partListEntries.value.find((item) => item.partUUID === partUUID)
  if (!entry || entry.latLngs.length < 3) return

  if (drawingMode.value) {
    setDrawingMode(false)
  }
  cancelRenameLocalPart()

  editingPartUUID.value = partUUID
  editingVertices.value = entry.latLngs.map((point) => [...point])
  editVertexHistory.value = []
  selectedEditVertexIndex.value = null
  polygonEditMode.value = true
  rebuildEditHandles()
  syncMapInteractionCursor()
}

const pushEditVertex = (latlng: L.LatLng) => {
  const point: [number, number] = [latlng.lat, latlng.lng]
  const insertIndex = findVertexInsertIndex(editingVertices.value, point)
  editingVertices.value.splice(insertIndex, 0, point)
  editVertexHistory.value.push({ type: 'insert', index: insertIndex })
  if (selectedEditVertexIndex.value !== null && insertIndex <= selectedEditVertexIndex.value) {
    selectedEditVertexIndex.value += 1
  }
  rebuildEditHandles()
}

const deleteEditVertexAt = (index: number) => {
  if (editingVertices.value.length <= 3) return
  const point = [...editingVertices.value[index]] as [number, number]
  editingVertices.value.splice(index, 1)
  editVertexHistory.value.push({ type: 'delete', index, point })
  if (selectedEditVertexIndex.value === index) {
    selectedEditVertexIndex.value = null
  } else if (selectedEditVertexIndex.value !== null && selectedEditVertexIndex.value > index) {
    selectedEditVertexIndex.value -= 1
  }
  rebuildEditHandles()
}

const deleteSelectedEditVertex = () => {
  const index = selectedEditVertexIndex.value
  if (index === null) return
  deleteEditVertexAt(index)
}

const undoEditVertex = () => {
  const action = editVertexHistory.value.pop()
  if (!action) return

  if (action.type === 'insert') {
    if (editingVertices.value.length <= 3) {
      editVertexHistory.value.push(action)
      return
    }
    editingVertices.value.splice(action.index, 1)
    if (selectedEditVertexIndex.value !== null) {
      if (selectedEditVertexIndex.value === action.index) {
        selectedEditVertexIndex.value = null
      } else if (selectedEditVertexIndex.value > action.index) {
        selectedEditVertexIndex.value -= 1
      }
    }
  } else {
    editingVertices.value.splice(action.index, 0, [...action.point])
    if (selectedEditVertexIndex.value !== null && selectedEditVertexIndex.value >= action.index) {
      selectedEditVertexIndex.value += 1
    }
  }

  rebuildEditHandles()
}

const savePolygonEdit = () => {
  const partUUID = editingPartUUID.value
  if (!partUUID || editingVertices.value.length < 3) return
  const latLngs = editingVertices.value.map((point) => [...point] as [number, number])
  persistPartGeometry(partUUID, latLngs)
  const keepSelection = partUUID
  clearPolygonEditSession()
  renderPartGeometries()
  const layer = partPathLayers.get(keepSelection)
  if (layer) {
    setSelectedPartLayer(layer, keepSelection)
  }
}

const cancelPolygonEdit = () => {
  if (!polygonEditMode.value) return
  const keepSelection = editingPartUUID.value
  clearPolygonEditSession()
  renderPartGeometries()
  if (keepSelection) {
    const layer = partPathLayers.get(keepSelection)
    if (layer) {
      setSelectedPartLayer(layer, keepSelection)
    }
  }
}

const startRenameLocalPart = (sourceId: string) => {
  const part = localParts.value.find((item) => item.id === sourceId)
  if (!part) return
  renamingLocalPartId.value = sourceId
  renamingLocalPartName.value = part.name
}

const commitRenameLocalPart = () => {
  const name = renamingLocalPartName.value.trim()
  if (!renamingLocalPartId.value || !name) {
    cancelRenameLocalPart()
    return
  }
  const part = localParts.value.find((item) => item.id === renamingLocalPartId.value)
  if (part) {
    part.name = name
    persistLocalParts()
    const partUUID = `local:${part.id}`
    const entry = partListEntries.value.find((item) => item.partUUID === partUUID)
    if (entry) {
      entry.partName = name
    }
    const polygon = partPathLayers.get(partUUID)
    polygon?.bindTooltip(name, { sticky: true })
  }
  cancelRenameLocalPart()
}

const cancelRenameLocalPart = () => {
  renamingLocalPartId.value = null
  renamingLocalPartName.value = ''
}

const toLatLng = (point: PartCoordinate): [number, number] | null => {
  const lat = Number(point.lat)
  const lng = Number(point.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return [lat, lng]
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180

const calcDistanceKm = (a: [number, number], b: [number, number]) => {
  const earthRadiusKm = 6371
  const dLat = toRadians(b[0] - a[0])
  const dLng = toRadians(b[1] - a[1])
  const lat1 = toRadians(a[0])
  const lat2 = toRadians(b[0])

  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
  return earthRadiusKm * c
}

const isNearProjectCenter = (point: [number, number]) =>
  calcDistanceKm(projectCenter.value, point) <= MAX_PART_POINT_DISTANCE_KM

const applyPartVisibility = (entry: PartListEntry) => {
  if (!partLayerGroup || !entry.drawable) return

  const layer = partLayers.get(entry.partUUID)
  if (!layer) return

  if (entry.visible) {
    if (!partLayerGroup.hasLayer(layer)) {
      partLayerGroup.addLayer(layer)
    }
  } else if (partLayerGroup.hasLayer(layer)) {
    partLayerGroup.removeLayer(layer)
    if (selectedPartUUID.value === entry.partUUID) {
      setSelectedPartLayer(null, null)
    }
  }
}

const persistLocalParts = () => {
  if (!projectUUID.value) return
  localStorage.setItem(getLocalPartStorageKey(), JSON.stringify(localParts.value))
}

const loadLocalParts = () => {
  if (!projectUUID.value) {
    localParts.value = []
    return
  }
  const raw = localStorage.getItem(getLocalPartStorageKey())
  if (!raw) {
    localParts.value = []
    return
  }

  try {
    const parsed = JSON.parse(raw) as Array<{
      id?: unknown
      name?: unknown
      latLngs?: unknown
      visible?: unknown
      color?: unknown
      fillColor?: unknown
    }>
    localParts.value = parsed
      .map((item) => {
        const id = typeof item.id === 'string' ? item.id : ''
        const name = typeof item.name === 'string' ? item.name : ''
        const latLngs = Array.isArray(item.latLngs)
          ? item.latLngs
              .map((point) => {
                if (!Array.isArray(point) || point.length !== 2) return null
                const lat = Number(point[0])
                const lng = Number(point[1])
                if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
                return [lat, lng] as [number, number]
              })
              .filter((point): point is [number, number] => Boolean(point))
          : []
        const visible = typeof item.visible === 'boolean' ? item.visible : true
        const color = isHexColor(item.color) ? item.color : undefined
        const fillColor = isHexColor(item.fillColor) ? item.fillColor : undefined
        if (!id || !latLngs.length) return null
        return {
          id,
          name: name || '本地 Polygon',
          latLngs,
          visible,
          ...(color ? { color } : {}),
          ...(fillColor ? { fillColor } : {}),
        }
      })
      .filter((item) => item !== null)
  } catch {
    localParts.value = []
  }
}

const togglePartVisibility = (partUUID: string) => {
  const entry = partListEntries.value.find((item) => item.partUUID === partUUID)
  if (!entry || !entry.drawable) return

  entry.visible = !entry.visible
  applyPartVisibility(entry)
  if (entry.source === 'local') {
    const localPart = localParts.value.find((item) => item.id === entry.sourceId)
    if (localPart) {
      localPart.visible = entry.visible
      persistLocalParts()
    }
  }
}

const toggleAllPartVisibility = () => {
  if (!hasDrawableParts.value) return

  const nextVisible = !allDrawableVisible.value
  for (const entry of drawablePartList.value) {
    entry.visible = nextVisible
    applyPartVisibility(entry)
  }
}

const toggleAllLocalVisibility = () => {
  if (!hasLocalParts.value) return
  const nextVisible = !allLocalVisible.value
  for (const entry of localPartEntries.value) {
    entry.visible = nextVisible
    applyPartVisibility(entry)
    const localPart = localParts.value.find((item) => item.id === entry.sourceId)
    if (localPart) {
      localPart.visible = nextVisible
    }
  }
  persistLocalParts()
}

const flyToPart = (partUUID: string) => {
  if (!mapInstance) return

  const entry = partListEntries.value.find((item) => item.partUUID === partUUID)
  if (!entry || !entry.latLngs.length) return

  const bounds = L.latLngBounds(entry.latLngs)
  if (entry.latLngs.length >= 3 && bounds.isValid()) {
    mapInstance.fitBounds(bounds, {
      padding: [40, 40],
      maxZoom: 18,
    })
  } else if (entry.latLngs.length === 2) {
    mapInstance.fitBounds(bounds, {
      padding: [40, 40],
      maxZoom: 18,
    })
  } else {
    mapInstance.setView(entry.latLngs[0], FLY_TO_ZOOM)
  }

  const pathLayer = partPathLayers.get(entry.partUUID)
  if (pathLayer && entry.visible) {
    setSelectedPartLayer(pathLayer, entry.partUUID)
  }
}

const syncMapInteractionCursor = () => {
  if (!mapRef.value) return
  mapRef.value.classList.toggle('is-drawing', drawingMode.value)
  mapRef.value.classList.toggle('is-editing-polygon', polygonEditMode.value)
}

const syncDrawingShapeLayers = () => {
  if (!drawingLayerGroup) return

  if (drawingPoints.value.length >= 2) {
    if (drawingLineLayer) {
      drawingLineLayer.setLatLngs(drawingPoints.value)
    } else {
      drawingLineLayer = L.polyline(drawingPoints.value, drawingLineStyle)
      drawingLayerGroup.addLayer(drawingLineLayer)
    }
  } else if (drawingLineLayer) {
    drawingLayerGroup.removeLayer(drawingLineLayer)
    drawingLineLayer = null
  }

  if (drawingPoints.value.length >= 3) {
    if (drawingPolygonLayer) {
      drawingPolygonLayer.setLatLngs(drawingPoints.value)
    } else {
      drawingPolygonLayer = L.polygon(drawingPoints.value, drawingPolygonStyle)
      drawingLayerGroup.addLayer(drawingPolygonLayer)
    }
  } else if (drawingPolygonLayer) {
    drawingLayerGroup.removeLayer(drawingPolygonLayer)
    drawingPolygonLayer = null
  }
}

const syncDrawingPreview = () => {
  if (!mapInstance) return
  if (!drawingLayerGroup) {
    drawingLayerGroup = L.layerGroup().addTo(mapInstance)
  }
  const layerGroup = drawingLayerGroup

  if (drawingLineLayer) {
    layerGroup.removeLayer(drawingLineLayer)
    drawingLineLayer = null
  }
  if (drawingPolygonLayer) {
    layerGroup.removeLayer(drawingPolygonLayer)
    drawingPolygonLayer = null
  }
  drawingPointLayers.forEach((layer) => layerGroup.removeLayer(layer))
  drawingPointLayers.splice(0, drawingPointLayers.length)

  drawingPoints.value.forEach((point, index) => {
    const marker = L.marker(point, {
      icon: createDrawingPointIcon(),
      draggable: true,
    })
    marker.on('drag', () => {
      const { lat, lng } = marker.getLatLng()
      drawingPoints.value[index] = [lat, lng]
      syncDrawingShapeLayers()
    })
    marker.on('click', (event) => {
      L.DomEvent.stopPropagation(event)
    })
    marker.on('dragstart', () => {
      mapInstance?.dragging.disable()
    })
    marker.on('dragend', () => {
      if (!drawingMode.value) return
      mapInstance?.dragging.disable()
    })
    layerGroup.addLayer(marker)
    drawingPointLayers.push(marker)
  })

  syncDrawingShapeLayers()
}

const clearDrawingPreview = () => {
  drawingPoints.value = []
  if (!drawingLayerGroup) return
  drawingLayerGroup.clearLayers()
  drawingLineLayer = null
  drawingPolygonLayer = null
  drawingPointLayers.splice(0, drawingPointLayers.length)
}

const setDrawingMode = (enabled: boolean) => {
  if (enabled && polygonEditMode.value) {
    cancelPolygonEdit()
  }
  drawingMode.value = enabled
  if (mapInstance) {
    if (enabled) {
      mapInstance.dragging.disable()
      mapInstance.doubleClickZoom.disable()
      mapInstance.touchZoom.disable()
      mapInstance.boxZoom.disable()
      mapInstance.keyboard.disable()
    } else {
      mapInstance.dragging.enable()
      mapInstance.doubleClickZoom.enable()
      mapInstance.scrollWheelZoom.enable()
      mapInstance.touchZoom.enable()
      mapInstance.boxZoom.enable()
      mapInstance.keyboard.enable()
      clearDrawingPreview()
    }
  }
  syncMapInteractionCursor()
}

const pushDrawingPoint = (latlng: L.LatLng) => {
  drawingPoints.value.push([latlng.lat, latlng.lng])
  syncDrawingPreview()
}

const undoDrawingPoint = () => {
  if (!drawingPoints.value.length) return
  drawingPoints.value.pop()
  syncDrawingPreview()
}

const saveLocalPart = () => {
  if (drawingPoints.value.length < 3) return
  const id = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  localParts.value.push({
    id,
    name: nextLocalPartName(),
    latLngs: [...drawingPoints.value],
    visible: true,
  })
  persistLocalParts()
  setDrawingMode(false)
  renderPartGeometries()
}

const removeLocalPart = (sourceId: string) => {
  const partUUID = `local:${sourceId}`
  if (editingPartUUID.value === partUUID) {
    clearPolygonEditSession()
  }
  if (renamingLocalPartId.value === sourceId) {
    cancelRenameLocalPart()
  }
  const localEntry = partListEntries.value.find(
    (item) => item.source === 'local' && item.sourceId === sourceId,
  )
  if (localEntry && selectedPartUUID.value === localEntry.partUUID) {
    setSelectedPartLayer(null, null)
  }
  localParts.value = localParts.value.filter((item) => item.id !== sourceId)
  persistLocalParts()
  renderPartGeometries()
}

const renderPartGeometries = () => {
  if (!mapInstance) return

  if (polygonEditMode.value) {
    clearPolygonEditSession()
  }

  const previousVisibility = new Map(partListEntries.value.map((item) => [item.partUUID, item.visible]))
  const previousSelection = selectedPartUUID.value

  if (partLayerGroup) {
    partLayerGroup.removeFrom(mapInstance)
    partLayerGroup = null
  }
  selectedPartLayer = null
  selectedPartUUID.value = null
  partLayers.clear()
  partPathLayers.clear()

  partLayerGroup = L.layerGroup().addTo(mapInstance)
  partListEntries.value = []

  const bounds = L.latLngBounds([projectCenter.value])
  let hasPartGeometry = false
  let drawablePartCount = 0
  let emptyCoordPartCount = 0
  let farPartCount = 0

  for (const part of state.parts) {
    const partName = part.partName || 'Unnamed Part'
    const rawLatLngs = part.coordinates.map(toLatLng).filter((point): point is [number, number] => Boolean(point))

    if (!rawLatLngs.length) {
      emptyCoordPartCount += 1
      partListEntries.value.push({
        partUUID: part.partUUID,
        source: 'remote',
        sourceId: part.partUUID,
        partName,
        visible: false,
        drawable: false,
        disabledReason: '无坐标',
        latLngs: [],
      })
      continue
    }

    const geometryOverride = partGeometryOverrides.value[part.partUUID]
    const latLngs =
      geometryOverride && geometryOverride.length >= 3
        ? geometryOverride.map((point) => [...point] as [number, number])
        : rawLatLngs.filter(isNearProjectCenter)
    if (!latLngs.length) {
      farPartCount += 1
      partListEntries.value.push({
        partUUID: part.partUUID,
        source: 'remote',
        sourceId: part.partUUID,
        partName,
        visible: false,
        drawable: false,
        disabledReason: '坐标超距',
        latLngs: rawLatLngs,
      })
      continue
    }

    const visible = previousVisibility.get(part.partUUID) ?? true
    const tooltip = partName
    let layer: L.Layer

    if (latLngs.length >= 3) {
      const polygon = L.polygon(latLngs, getPolygonStyleForPart(part.partUUID, false))
      polygon.bindTooltip(tooltip, { sticky: true })
      bindPolygonSelect(polygon, part.partUUID)
      layer = polygon
      partPathLayers.set(part.partUUID, polygon)
    } else if (latLngs.length === 2) {
      const polyline = L.polyline(latLngs, {
        color: '#2563eb',
        weight: 3,
      })
      polyline.bindTooltip(tooltip, { sticky: true })
      layer = polyline
    } else {
      const marker = L.circleMarker(latLngs[0], {
        color: '#1d4ed8',
        fillColor: '#3b82f6',
        fillOpacity: 0.8,
        radius: 5,
      })
      marker.bindTooltip(tooltip, { sticky: true })
      layer = marker
    }

    partLayers.set(part.partUUID, layer)

    const entry: PartListEntry = {
      partUUID: part.partUUID,
      source: 'remote',
      sourceId: part.partUUID,
      partName,
      visible,
      drawable: true,
      disabledReason: '',
      latLngs,
    }
    partListEntries.value.push(entry)

    if (visible) {
      partLayerGroup.addLayer(layer)
    }

    latLngs.forEach((point) => bounds.extend(point))
    hasPartGeometry = true
    drawablePartCount += 1
  }

  for (const localPart of localParts.value) {
    if (!localPart.latLngs.length) continue
    const partUUID = `local:${localPart.id}`
    const visible = previousVisibility.get(partUUID) ?? localPart.visible
    const polygon = L.polygon(localPart.latLngs, getPolygonStyleForPart(partUUID, false))
    polygon.bindTooltip(localPart.name, { sticky: true })
    bindPolygonSelect(polygon, partUUID)

    partLayers.set(partUUID, polygon)
    partPathLayers.set(partUUID, polygon)
    partListEntries.value.push({
      partUUID,
      source: 'local',
      sourceId: localPart.id,
      partName: localPart.name,
      visible,
      drawable: true,
      disabledReason: '',
      latLngs: localPart.latLngs,
    })

    if (visible) {
      partLayerGroup.addLayer(polygon)
    }
    localPart.visible = visible
    localPart.latLngs.forEach((point) => bounds.extend(point))
    hasPartGeometry = true
  }

  state.drawablePartCount = drawablePartCount
  state.emptyCoordPartCount = emptyCoordPartCount
  state.farPartCount = farPartCount

  if (hasPartGeometry && bounds.isValid()) {
    mapInstance.fitBounds(bounds, {
      padding: [30, 30],
      maxZoom: 18,
    })
  }

  if (previousSelection && partPathLayers.has(previousSelection)) {
    const layer = partPathLayers.get(previousSelection)
    if (layer) {
      setSelectedPartLayer(layer, previousSelection)
    }
  }
}

const renderMap = async () => {
  if (!state.project) return

  await nextTick()

  if (!mapRef.value) return

  destroyMap()

  mapInstance = L.map(mapRef.value, {
    center: projectCenter.value,
    zoom: DEFAULT_ZOOM,
    minZoom: 10,
    maxZoom: 20,
  })

  L.tileLayer(tileUrl, {
    attribution: '© 地政總署 香港特別行政區政府',
    minZoom: 10,
    maxZoom: 20,
  }).addTo(mapInstance)

  L.marker(projectCenter.value)
    .addTo(mapInstance)
    .bindPopup(`<b>${state.project.name}</b><br/>${projectCenter.value[0]}, ${projectCenter.value[1]}`)
    .openPopup()

  renderPartGeometries()

  state.zoomLevel = mapInstance.getZoom()
  mapInstance.on('mousemove', (event) => {
    state.currentCoords = {
      lat: event.latlng.lat,
      lng: event.latlng.lng,
    }
  })
  mapInstance.on('click', (event) => {
    if (drawingMode.value) {
      pushDrawingPoint(event.latlng)
      return
    }
    if (polygonEditMode.value) {
      pushEditVertex(event.latlng)
      return
    }
    if (selectedPartUUID.value) {
      setSelectedPartLayer(null, null)
    }
  })
  mapInstance.on('zoomend', () => {
    if (!mapInstance) return
    state.zoomLevel = mapInstance.getZoom()
  })

  syncMapInteractionCursor()
  mapInstance.invalidateSize()
}

const loadProject = async () => {
  state.loading = true
  state.error = ''
  state.partError = ''
  state.project = null
  state.parts = []
  state.drawablePartCount = 0
  state.emptyCoordPartCount = 0
  state.farPartCount = 0
  partListEntries.value = []
  drawingPoints.value = []
  setDrawingMode(false)
  loadLocalParts()
  loadPartColorOverrides()
  loadPartGeometryOverrides()

  try {
    const response = await requestCompanyProjects()

    if (response.code !== API_SUCCESS_CODE) {
      state.error = response.msg || 'Failed to load project.'
      return
    }

    const allProjects = (response.result ?? []).flatMap((company) => company.projects)
    const project = allProjects.find((item) => item.projectUUID === projectUUID.value)

    if (!project) {
      state.error = 'Project not found.'
      return
    }

    state.project = project

    try {
      const partResponse = await requestPartIndex()

      if (partResponse.code !== API_SUCCESS_CODE) {
        state.partError = partResponse.msg || 'Failed to load part polygons.'
        return
      }

      const projectPartIndex = (partResponse.result ?? []).find((item) => item.projectUUID === projectUUID.value)
      state.parts = projectPartIndex?.parts ?? []
    } catch (error) {
      state.partError = error instanceof Error ? error.message : 'Failed to load part polygons.'
    }
  } catch (error) {
    state.error = error instanceof Error ? error.message : 'Failed to load project.'
  } finally {
    state.loading = false
  }
}

const applyMobilePanelDefaults = () => {
  if (!window.matchMedia('(max-width: 639px)').matches) return
  panelExpanded.value = false
  mapInfoExpanded.value = false
  partListExpanded.value = false
  localPartListExpanded.value = false
}

onMounted(() => {
  applyMobilePanelDefaults()
  void loadProject()
})

watch(
  () => [state.project, state.loading] as const,
  async ([project, loading]) => {
    if (!project || loading) return
    await renderMap()
  },
  { flush: 'post' },
)

onUnmounted(() => {
  destroyMap()
})
</script>

<template>
  <section class="relative h-screen w-screen overflow-hidden bg-white">
    <div v-if="state.project && !state.loading && !state.error" ref="mapRef" class="h-full w-full" />

    <div
      class="map-info-panel pointer-events-auto absolute right-2 bottom-2 left-2 z-[500] flex max-h-[42vh] flex-col overflow-hidden rounded-lg bg-white/95 shadow-[0_4px_12px_rgba(0,0,0,0.25)] sm:top-4 sm:right-4 sm:bottom-auto sm:left-auto sm:max-h-[calc(100vh-1rem)] sm:w-[320px] sm:bg-white"
    >
      <button
        class="flex w-full shrink-0 items-center justify-between gap-2 border-b border-blue-100 px-3 py-2 text-left sm:px-4 sm:py-2.5"
        type="button"
        @click="panelExpanded = !panelExpanded"
      >
        <h3 class="m-0 text-sm font-semibold text-blue-900 sm:text-base">项目地图信息</h3>
        <span
          class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-blue-700 transition"
          :class="{ 'rotate-180': panelExpanded }"
          aria-hidden="true"
        >
          <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </span>
      </button>

      <div
        v-show="panelExpanded"
        class="panel-body-scroll min-h-0 flex-1 overflow-y-auto p-2 sm:max-h-[min(70vh,520px)] sm:flex-none sm:p-4 sm:pt-3"
      >
        <button
          class="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-left transition hover:bg-blue-50"
          type="button"
          @click="mapInfoExpanded = !mapInfoExpanded"
        >
          <span class="text-sm font-medium text-blue-900">香港地理數據地圖</span>
          <span
            class="inline-flex h-5 w-5 shrink-0 items-center justify-center text-blue-600 transition"
            :class="{ 'rotate-180': mapInfoExpanded }"
            aria-hidden="true"
          >
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
        </button>

        <div v-show="mapInfoExpanded" class="mt-2 px-1">
          <p class="m-0 text-xs text-blue-800">
            <strong>坐标系统:</strong> WGS84
          </p>
          <p class="m-0 mt-1 text-xs text-blue-800">
            <strong>缩放级别:</strong> {{ state.zoomLevel }}
          </p>
          <p v-if="state.project" class="m-0 mt-1 text-xs text-blue-800">
            <strong>项目:</strong> {{ state.project.name }}
          </p>
          <p v-if="state.project" class="m-0 mt-1 text-xs text-blue-800">
            <strong>中心点:</strong>
            {{ projectCenter[0].toFixed(6) }}, {{ projectCenter[1].toFixed(6) }}
          </p>
          <p v-if="state.project" class="m-0 mt-1 text-xs text-blue-800">
            <strong>Polygon 数量:</strong> {{ state.parts.length }}
          </p>
          <p v-if="state.project" class="m-0 mt-1 text-xs text-blue-800">
            <strong>可绘制 Polygon:</strong> {{ state.drawablePartCount }}
          </p>
          <p v-if="state.partError" class="m-0 mt-1 text-xs text-red-600">
            <strong>Polygon 图层:</strong> {{ state.partError }}
          </p>
          <p v-if="state.currentCoords" class="m-0 mt-1 text-xs text-blue-800">
            <strong>鼠标坐标:</strong><br />
            纬度: {{ state.currentCoords.lat.toFixed(5) }}<br />
            经度: {{ state.currentCoords.lng.toFixed(5) }}
          </p>
          <p v-else class="m-0 mt-1 text-xs text-blue-700">将鼠标移动到地图上查看实时坐标</p>
        </div>

        <div v-if="selectedPolygonPartUUID && selectedPartColors" class="mt-2 border-t border-blue-100 pt-2 sm:mt-3 sm:pt-3">
          <p class="m-0 text-xs font-semibold text-blue-900">Polygon 颜色</p>
          <p class="m-0 mt-1 text-[11px] text-blue-700">选中 Polygon 后可修改边框与填充色。</p>
          <div class="mt-2 flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-1.5 text-xs text-blue-800">
              <span class="w-10">边框</span>
              <input
                class="h-8 w-10 cursor-pointer rounded border border-blue-200 bg-white p-0.5"
                type="color"
                :value="selectedPartColors.color"
                @input="updateSelectedStrokeColor(($event.target as HTMLInputElement).value)"
              />
            </label>
            <label class="flex items-center gap-1.5 text-xs text-blue-800">
              <span class="w-10">填充</span>
              <input
                class="h-8 w-10 cursor-pointer rounded border border-blue-200 bg-white p-0.5"
                type="color"
                :value="selectedPartColors.fillColor"
                @input="updateSelectedFillColor(($event.target as HTMLInputElement).value)"
              />
            </label>
          </div>
        </div>

        <div v-if="selectedLocalPartId" class="mt-2 border-t border-blue-100 pt-2 sm:mt-3 sm:pt-3">
          <p class="m-0 text-xs font-semibold text-blue-900">本地 Polygon 名称</p>
          <div v-if="renamingLocalPartId === selectedLocalPartId" class="mt-2 flex items-center gap-1.5">
            <input
              v-model="renamingLocalPartName"
              class="min-w-0 flex-1 rounded-md border border-blue-200 px-2 py-1 text-xs text-blue-900 outline-none focus:border-blue-400"
              type="text"
              maxlength="64"
              @keydown.enter="commitRenameLocalPart"
              @keydown.esc="cancelRenameLocalPart"
            />
            <button
              class="shrink-0 rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-xs text-blue-700 hover:bg-blue-100"
              type="button"
              @click="commitRenameLocalPart"
            >
              保存
            </button>
            <button
              class="shrink-0 rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 hover:bg-blue-50"
              type="button"
              @click="cancelRenameLocalPart"
            >
              取消
            </button>
          </div>
          <div v-else class="mt-2 flex items-center gap-1.5">
            <p class="m-0 min-w-0 flex-1 truncate text-xs text-blue-800">
              {{ localParts.find((item) => item.id === selectedLocalPartId)?.name }}
            </p>
            <button
              class="shrink-0 rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 hover:bg-blue-50"
              type="button"
              @click="startRenameLocalPart(selectedLocalPartId)"
            >
              重命名
            </button>
          </div>
        </div>

        <div v-if="selectedPolygonPartUUID" class="mt-2 border-t border-blue-100 pt-2 sm:mt-3 sm:pt-3">
          <p class="m-0 text-xs font-semibold text-blue-900">Polygon 形状</p>
          <p v-if="!polygonEditMode" class="m-0 mt-1 text-[11px] text-blue-700">
            编辑后可拖动顶点，或点击地图在最近的边上插入顶点。
          </p>
          <p v-else class="m-0 mt-1 text-[11px] text-blue-700">
            拖动圆点调整形状；点击地图在最近的边上插入顶点；点击圆点选中后删除，或双击圆点删除（至少保留 3 个）。
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              v-if="!polygonEditMode"
              class="rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-50"
              type="button"
              @click="startPolygonEdit"
            >
              编辑形状
            </button>
            <template v-else>
              <button
                class="rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
                type="button"
                :disabled="selectedEditVertexIndex === null || editingVertices.length <= 3"
                @click="deleteSelectedEditVertex"
              >
                删除顶点
              </button>
              <button
                class="rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
                type="button"
                :disabled="!editVertexHistory.length"
                @click="undoEditVertex"
              >
                撤销
              </button>
              <button
                class="rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-100"
                type="button"
                @click="savePolygonEdit"
              >
                保存形状
              </button>
              <button
                class="rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-50"
                type="button"
                @click="cancelPolygonEdit"
              >
                取消编辑
              </button>
            </template>
          </div>
        </div>

        <div class="mt-2 border-t border-blue-100 pt-2 sm:mt-3 sm:pt-3">
          <p class="m-0 text-xs font-semibold text-blue-900">本地绘制</p>
          <p class="m-0 mt-1 text-[11px] text-blue-700">
            {{ drawingMode ? '点击地图添加顶点，支持手机触摸点选。' : '进入绘制模式后可在地图上点选绘制 Polygon。' }}
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              class="rounded-md border px-2 py-1 text-xs transition"
              :class="
                drawingMode
                  ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100'
                  : 'border-blue-200 bg-white text-blue-700 hover:bg-blue-50'
              "
              type="button"
              @click="setDrawingMode(!drawingMode)"
            >
              {{ drawingMode ? '退出绘制' : '绘制' }}
            </button>
            <button
              class="rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              :disabled="!drawingMode || !drawingPoints.length"
              @click="undoDrawingPoint"
            >
              撤销
            </button>
            <button
              class="rounded-md border border-blue-200 bg-white px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              :disabled="!drawingMode || !drawingPoints.length"
              @click="clearDrawingPreview"
            >
              清空
            </button>
            <button
              class="rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-xs text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              :disabled="!drawingMode || drawingPoints.length < 3"
              @click="saveLocalPart"
            >
              保存本地 Polygon
            </button>
          </div>
          <p v-if="drawingMode" class="m-0 mt-1 text-[11px] text-blue-700">
            已添加 {{ drawingPoints.length }} 个顶点{{ drawingPoints.length < 3 ? '（至少 3 个才能保存）' : '' }}
          </p>
        </div>

        <div class="mt-2 border-t border-blue-100 pt-2 sm:mt-3 sm:pt-3">
          <div class="flex w-full items-center gap-1 rounded-md px-1 py-1 transition hover:bg-blue-50">
            <button
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              :disabled="!hasDrawableParts"
              :title="allDrawableVisible ? '隐藏全部 Polygon' : '显示全部 Polygon'"
              @click.stop="toggleAllPartVisibility"
            >
              <svg
                v-if="allDrawableVisible"
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <svg
                v-else
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M1 1l22 22" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <button
              class="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md py-0.5 pr-0.5 text-left"
              type="button"
              @click="partListExpanded = !partListExpanded"
            >
              <span class="text-sm font-medium text-blue-900">Polygon 列表</span>
              <span class="flex shrink-0 items-center gap-1 text-xs text-blue-600">
                {{ drawablePartList.length }} 项
                <span
                  class="inline-flex h-5 w-5 items-center justify-center transition"
                  :class="{ 'rotate-180': partListExpanded }"
                  aria-hidden="true"
                >
                  <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </span>
              </span>
            </button>
          </div>

          <ul
            v-show="partListExpanded"
            class="panel-list-scroll m-0 mt-1.5 max-h-24 list-none space-y-1 overflow-y-auto p-0 sm:mt-2 sm:max-h-56"
          >
            <li
              v-for="entry in drawablePartList"
              :key="entry.partUUID"
              class="flex items-center gap-1 rounded-md border border-transparent transition"
              :class="
                selectedPartUUID === entry.partUUID
                  ? 'border-blue-200 bg-blue-50'
                  : 'hover:border-blue-100 hover:bg-slate-50'
              "
            >
              <button
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
                type="button"
                :disabled="!entry.drawable"
                :title="entry.drawable ? (entry.visible ? '隐藏 Polygon' : '显示 Polygon') : entry.disabledReason"
                @click.stop="togglePartVisibility(entry.partUUID)"
              >
                <svg
                  v-if="entry.drawable && entry.visible"
                  class="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <svg
                  v-else
                  class="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M1 1l22 22" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>

              <button
                class="min-w-0 flex-1 truncate py-2 pr-2 text-left text-xs text-blue-900 disabled:cursor-not-allowed disabled:text-slate-400"
                type="button"
                :disabled="!entry.latLngs.length"
                :title="entry.drawable ? '定位到 Polygon' : entry.disabledReason"
                @click="flyToPart(entry.partUUID)"
              >
                {{ entry.partName }}
                <span v-if="!entry.drawable" class="ml-1 text-[10px] text-slate-500">({{ entry.disabledReason }})</span>
              </button>
            </li>
            <li v-if="!drawablePartList.length" class="px-2 py-2 text-xs text-slate-500">暂无 Polygon 数据</li>
          </ul>
        </div>

        <div class="mt-2 border-t border-blue-100 pt-2 sm:mt-3 sm:pt-3">
          <div class="flex w-full items-center gap-1 rounded-md px-1 py-1 transition hover:bg-blue-50">
            <button
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
              type="button"
              :disabled="!hasLocalParts"
              :title="allLocalVisible ? '隐藏全部本地 Polygon' : '显示全部本地 Polygon'"
              @click.stop="toggleAllLocalVisibility"
            >
              <svg
                v-if="allLocalVisible"
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <svg
                v-else
                class="h-4 w-4"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M1 1l22 22" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <button
              class="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md py-0.5 pr-0.5 text-left"
              type="button"
              @click="localPartListExpanded = !localPartListExpanded"
            >
              <span class="text-sm font-medium text-blue-900">本地 Polygon</span>
              <span class="flex shrink-0 items-center gap-1 text-xs text-blue-600">
                {{ localPartEntries.length }} 项
                <span
                  class="inline-flex h-5 w-5 items-center justify-center transition"
                  :class="{ 'rotate-180': localPartListExpanded }"
                  aria-hidden="true"
                >
                  <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </span>
              </span>
            </button>
          </div>

          <ul
            v-show="localPartListExpanded"
            class="panel-list-scroll m-0 mt-1.5 max-h-24 list-none space-y-1 overflow-y-auto p-0 sm:mt-2 sm:max-h-56"
          >
            <li
              v-for="entry in localPartEntries"
              :key="entry.partUUID"
              class="flex items-center gap-1 rounded-md border border-transparent transition"
              :class="
                selectedPartUUID === entry.partUUID
                  ? 'border-blue-200 bg-blue-50'
                  : 'hover:border-blue-100 hover:bg-slate-50'
              "
            >
              <button
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-40"
                type="button"
                :disabled="!entry.drawable"
                :title="entry.visible ? '隐藏 Polygon' : '显示 Polygon'"
                @click.stop="togglePartVisibility(entry.partUUID)"
              >
                <svg
                  v-if="entry.visible"
                  class="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <svg
                  v-else
                  class="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-10-8-10-8a18.45 18.45 0 0 1 5.06-5.94"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M1 1l22 22" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>

              <template v-if="renamingLocalPartId === entry.sourceId">
                <input
                  v-model="renamingLocalPartName"
                  class="min-w-0 flex-1 rounded border border-blue-200 px-1.5 py-1 text-xs text-blue-900 outline-none focus:border-blue-400"
                  type="text"
                  maxlength="64"
                  @click.stop
                  @keydown.enter="commitRenameLocalPart"
                  @keydown.esc="cancelRenameLocalPart"
                />
                <button
                  class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-blue-700 transition hover:bg-blue-100"
                  type="button"
                  title="保存名称"
                  @click.stop="commitRenameLocalPart"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path d="M5 13l4 4L19 7" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
                <button
                  class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-blue-700 transition hover:bg-blue-100"
                  type="button"
                  title="取消"
                  @click.stop="cancelRenameLocalPart"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              </template>
              <template v-else>
                <button
                  class="min-w-0 flex-1 truncate py-2 pr-1 text-left text-xs text-blue-900"
                  type="button"
                  title="定位到 Polygon"
                  @click="flyToPart(entry.partUUID)"
                >
                  {{ entry.partName }}
                </button>
                <button
                  class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-blue-700 transition hover:bg-blue-100"
                  type="button"
                  title="重命名"
                  @click.stop="startRenameLocalPart(entry.sourceId)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path
                      d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </button>
              </template>
              <button
                class="mr-1 inline-flex h-7 w-7 items-center justify-center rounded text-blue-700 transition hover:bg-blue-100"
                type="button"
                title="删除本地 Polygon"
                @click.stop="removeLocalPart(entry.sourceId)"
              >
                <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path d="M3 6h18" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M8 6V4h8v2" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="M19 6l-1 14H6L5 6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
            </li>
            <li v-if="!localPartEntries.length" class="px-2 py-2 text-xs text-slate-500">暂无本地 Polygon</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="absolute top-2 left-14 z-[500] sm:top-4 sm:left-20">
      <button
        class="h-8 rounded-lg border border-blue-200 bg-white px-2.5 text-xs font-medium text-blue-700 shadow-sm transition hover:bg-blue-50 sm:h-9 sm:px-3 sm:text-sm"
        type="button"
        @click="router.push({ name: 'projects' })"
      >
        返回项目列表
      </button>
    </div>

    <div v-if="state.loading" class="absolute inset-0 z-[400] grid place-items-center bg-white/70">
      <p class="m-0 rounded-md bg-white px-3 py-2 text-sm text-blue-700 shadow-sm">Loading map...</p>
    </div>

    <div v-else-if="state.error" class="absolute inset-0 z-[400] grid place-items-center bg-white">
      <p class="m-0 rounded-md bg-red-50 px-3 py-2 text-sm text-red-600">{{ state.error }}</p>
    </div>
  </section>
</template>

<style scoped>
:deep(.leaflet-container img),
:deep(.leaflet-container svg),
:deep(.leaflet-container canvas) {
  max-width: none !important;
}

:deep(.leaflet-container .leaflet-interactive:focus) {
  outline: none;
}

:deep(.leaflet-container.is-drawing),
:deep(.leaflet-container.is-editing-polygon) {
  cursor: crosshair;
}

:deep(.polygon-vertex-handle) {
  background: transparent;
  border: none;
}

:deep(.polygon-vertex-handle__dot) {
  display: block;
  width: 14px;
  height: 14px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: #2563eb;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}

:deep(.polygon-vertex-handle__dot--selected) {
  background: #dc2626;
  transform: scale(1.15);
}

:deep(.drawing-point-handle) {
  background: transparent;
  border: none;
}

:deep(.drawing-point-handle__dot) {
  display: block;
  width: 14px;
  height: 14px;
  border: 2px solid #fff;
  border-radius: 50%;
  background: #2563eb;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}

.panel-body-scroll,
.panel-list-scroll {
  scrollbar-gutter: stable;
}

@supports not (scrollbar-gutter: stable) {
  .panel-body-scroll {
    overflow-y: scroll;
  }

  .panel-list-scroll {
    overflow-y: scroll;
  }
}
</style>
