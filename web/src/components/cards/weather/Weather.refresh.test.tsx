import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Weather } from './Weather'

// The Weather card owns the useCache-backed fetch for the whole weather
// suite (issue #26359: the Auto-QA refresh-consistency check flagged the
// suite's WeatherSearch.tsx because its geocoding fetch had no card-level
// refresh control). These tests pin the header's RefreshButton wiring —
// the manual-refresh control the check asks data-fetching cards to carry —
// without touching the network: useWeatherData is mocked to a resolved
// snapshot the card renders in its loaded state.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback?: string) => fallback ?? _key }),
}))

const refetch = vi.fn()

vi.mock('./useWeatherData', () => ({
  useWeatherData: () => ({
    currentLocation: { id: '1', cityName: 'Paris', latitude: 0, longitude: 0 },
    savedLocations: [],
    weatherData: {
      current: { weatherCode: 0, temperature: 20, humidity: 50, feelsLike: 20, windSpeed: 5, isDaytime: true },
      forecast: [],
      hourly: [],
    },
    isLoading: false,
    isRefreshing: false,
    isFailed: false,
    consecutiveFailures: 0,
    isDemoFallback: false,
    lastRefresh: 1700000000000,
    refetch,
    selectCity: vi.fn(),
    saveCurrentLocation: vi.fn(),
    removeSavedLocation: vi.fn(),
    loadSavedLocation: vi.fn(),
  }),
}))

vi.mock('../CardDataContext', () => ({
  useCardLoadingState: vi.fn(),
}))

// The animated backgrounds and forecast/hourly panes are orthogonal to the
// refresh wiring; keep them out of the render tree so the test needs no
// canvas or resize machinery.
vi.mock('./WeatherAnimation', () => ({ WeatherAnimation: () => null }))
vi.mock('./WeatherForecast', () => ({ WeatherForecast: () => null }))
vi.mock('./WeatherHourly', () => ({ WeatherHourly: () => null }))

describe('Weather card refresh control', () => {
  it('renders a manual refresh button wired to the fetch refetch', () => {
    render(<Weather />)
    const button = screen.getByRole('button', { name: /last refresh/i })
    expect(button).toBeInTheDocument()
    expect(button).not.toBeDisabled()
  })

  it('invokes the cache refetch when the refresh control is clicked', () => {
    render(<Weather />)
    screen.getByRole('button', { name: /last refresh/i }).click()
    expect(refetch).toHaveBeenCalledTimes(1)
  })
})
