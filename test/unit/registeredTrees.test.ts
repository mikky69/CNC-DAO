import { describe, it, expect } from "vitest"
import { latLngToXY } from "@/lib/registeredTrees"

describe("Registered Trees & Projection (Unit Tests)", () => {
  describe("latLngToXY Projection", () => {
    it("maps (0, 0) to exactly (50%, 50%) center of map", () => {
      const { x, y } = latLngToXY(0, 0)
      expect(x).toBe(50)
      expect(y).toBe(50)
    })

    it("maps extreme boundaries correctly", () => {
      // North pole, Prime meridian: (90, 0) -> (50%, 0%)
      const northPole = latLngToXY(90, 0)
      expect(northPole.x).toBe(50)
      expect(northPole.y).toBe(0)

      // South pole: (-90, 0) -> (50%, 100%)
      const southPole = latLngToXY(-90, 0)
      expect(southPole.x).toBe(50)
      expect(southPole.y).toBe(100)

      // Date line east: (0, 180) -> (100%, 50%)
      const dateLineEast = latLngToXY(0, 180)
      expect(dateLineEast.x).toBe(100)
      expect(dateLineEast.y).toBe(50)

      // Date line west: (0, -180) -> (0%, 50%)
      const dateLineWest = latLngToXY(0, -180)
      expect(dateLineWest.x).toBe(0)
      expect(dateLineWest.y).toBe(50)
    })
  })
})
