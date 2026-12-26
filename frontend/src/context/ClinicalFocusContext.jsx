import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

const ClinicalFocusContext = createContext(null)

function snapshotKey(patientId, dataVersion) {
  return `${patientId || ''}:${dataVersion ?? 1}`
}

export function ClinicalFocusProvider({ children }) {
  const [selectedOrgan, setSelectedOrgan] = useState(null)
  const [highlightFactIds, setHighlightFactIds] = useState([])
  const [searchResult, setSearchResult] = useState(null)
  const [organHotspots, setOrganHotspots] = useState([])
  const [snapshot, setSnapshotState] = useState(null)
  const [openPatientId, setOpenPatientId] = useState(null)
  const pinRef = useRef({ patientId: null, dataVersion: null, snapshot: null })

  const pinSnapshot = useCallback((patientId, nextSnapshot) => {
    if (!patientId || !nextSnapshot) {
      pinRef.current = { patientId: null, dataVersion: null, snapshot: null }
      setSnapshotState(null)
      return null
    }
    const dataVersion = nextSnapshot.data_version ?? nextSnapshot.patient?.data_version ?? 1
    pinRef.current = { patientId, dataVersion, snapshot: nextSnapshot }
    setSnapshotState(nextSnapshot)
    if (nextSnapshot.organ_hotspots) setOrganHotspots(nextSnapshot.organ_hotspots)
    return nextSnapshot
  }, [])

  const getPinnedSnapshot = useCallback((patientId, dataVersion = null) => {
    const pin = pinRef.current
    if (!pin.snapshot || pin.patientId !== patientId) return null
    if (dataVersion != null && String(pin.dataVersion) !== String(dataVersion)) return null
    return pin.snapshot
  }, [])

  const invalidateSnapshot = useCallback((patientId = null) => {
    if (!patientId || pinRef.current.patientId === patientId) {
      pinRef.current = { patientId: null, dataVersion: null, snapshot: null }
      setSnapshotState(null)
    }
  }, [])

  const setSnapshot = useCallback(
    (nextSnapshot) => {
      if (!nextSnapshot) {
        invalidateSnapshot()
        return
      }
      pinSnapshot(nextSnapshot.patient_id || nextSnapshot.patient?.id, nextSnapshot)
    },
    [invalidateSnapshot, pinSnapshot]
  )

  const focusFacts = useCallback((factIds = [], organ = null) => {
    setHighlightFactIds((factIds || []).filter(Boolean))
    if (organ) setSelectedOrgan(organ)
  }, [])

  const value = useMemo(
    () => ({
      selectedOrgan,
      setSelectedOrgan,
      highlightFactIds,
      setHighlightFactIds,
      searchResult,
      setSearchResult,
      organHotspots,
      setOrganHotspots,
      snapshot,
      setSnapshot,
      pinSnapshot,
      getPinnedSnapshot,
      invalidateSnapshot,
      snapshotKey,
      focusFacts,
      openPatientId,
      setOpenPatientId,
    }),
    [
      selectedOrgan,
      highlightFactIds,
      searchResult,
      organHotspots,
      snapshot,
      setSnapshot,
      pinSnapshot,
      getPinnedSnapshot,
      invalidateSnapshot,
      focusFacts,
      openPatientId,
    ]
  )

  return <ClinicalFocusContext.Provider value={value}>{children}</ClinicalFocusContext.Provider>
}

export function useClinicalFocus() {
  return (
    useContext(ClinicalFocusContext) || {
      selectedOrgan: null,
      setSelectedOrgan: () => {},
      highlightFactIds: [],
      setHighlightFactIds: () => {},
      searchResult: null,
      setSearchResult: () => {},
      organHotspots: [],
      setOrganHotspots: () => {},
      snapshot: null,
      setSnapshot: () => {},
      pinSnapshot: () => null,
      getPinnedSnapshot: () => null,
      invalidateSnapshot: () => {},
      snapshotKey,
      focusFacts: () => {},
      openPatientId: null,
      setOpenPatientId: () => {},
    }
  )
}
