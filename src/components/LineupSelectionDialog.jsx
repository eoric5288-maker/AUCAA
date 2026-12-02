import { useState } from 'react'

function PlayerSelection({ title, players, selectedIds, onChange, disabled, roleLabel }) {
  const togglePlayer = (playerId) => {
    const id = Number(playerId)
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((selectedId) => selectedId !== id))
    } else if (selectedIds.length < 5) {
      onChange([...selectedIds, id])
    }
  }

  return (
    <section style={{ minWidth: 0 }}>
      <h3 style={{ margin: '0 0 8px', color: 'var(--text)', fontSize: 14 }}>{title}</h3>
      <div style={{ color: 'var(--text-muted)', fontSize: 11, marginBottom: 8 }}>
        {selectedIds.length}/5 {roleLabel}
      </div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 6,
        minWidth: 0,
        maxHeight: 300,
        overflowY: 'auto',
        overflowX: 'hidden',
      }}>
        {players.map((player) => {
          const id = Number(player.player_id)
          const selected = selectedIds.includes(id)
          const fouls = Number(player.stats?.fouls ?? player.fouls ?? 0)
          const unavailable = fouls >= 6
          return (
            <label
              key={id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                width: '100%',
                minWidth: 0,
                minHeight: 38,
                boxSizing: 'border-box',
                padding: '9px 10px',
                border: `1px solid ${selected ? 'var(--orange)' : 'var(--border)'}`,
                borderRadius: 7,
                color: unavailable ? 'var(--text-muted)' : 'var(--text)',
                background: selected ? 'rgba(249,115,22,0.1)' : 'var(--bg-panel)',
                opacity: unavailable ? 0.55 : 1,
                cursor: unavailable ? 'not-allowed' : 'pointer',
                marginBottom: 0,
                fontSize: 12,
                fontWeight: 500,
                letterSpacing: 'normal',
                textTransform: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={selected}
                disabled={disabled || (unavailable && !selected) || (!selected && selectedIds.length >= 5)}
                onChange={() => togglePlayer(id)}
                style={{
                  width: 16,
                  minWidth: 16,
                  maxWidth: 16,
                  height: 16,
                  flex: '0 0 16px',
                  margin: 0,
                  padding: 0,
                  accentColor: '#f97316',
                }}
              />
              <span style={{ minWidth: 0, flex: '1 1 0', fontSize: 12, lineHeight: 1.35, overflowWrap: 'anywhere' }}>
                #{player.jersey_number || '?'} {player.name}
                {player.position ? ` · ${player.position}` : ''}
              </span>
              {unavailable && (
                <span style={{ flex: '0 0 auto', marginLeft: 'auto', color: '#ef4444', fontSize: 9, fontWeight: 700 }}>
                  FOULED OUT
                </span>
              )}
            </label>
          )
        })}
        {players.length === 0 && (
          <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12 }}>No eligible players available.</div>
        )}
      </div>
    </section>
  )
}

export default function LineupSelectionDialog({
  game,
  homePlayers = [],
  awayPlayers = [],
  title = 'Choose the Starting Five',
  roleLabel = 'selected',
  description = 'Select exactly five eligible players for each team before the game begins.',
  confirmText = 'Start Game',
  loading = false,
  saving = false,
  error = '',
  canClose = true,
  onClose,
  onConfirm,
}) {
  const [homeSelected, setHomeSelected] = useState([])
  const [awaySelected, setAwaySelected] = useState([])
  const isReady = homeSelected.length === 5 && awaySelected.length === 5

  return (
    <div
      role="presentation"
      onClick={(event) => {
        if (canClose && event.target === event.currentTarget) onClose?.()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(0,0,0,0.78)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lineup-dialog-title"
        style={{
          width: 'min(900px, 100%)',
          maxHeight: '92vh',
          overflowY: 'auto',
          padding: 20,
          border: '1px solid var(--border)',
          borderRadius: 12,
          background: 'var(--bg-card)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.6)',
        }}
      >
        <h2 id="lineup-dialog-title" style={{ margin: '0 0 6px', color: 'var(--text)', fontSize: 18 }}>
          {title}
        </h2>
        <div style={{ marginBottom: 14, color: 'var(--text-muted)', fontSize: 12 }}>
          {game?.home_team_name} vs {game?.away_team_name}
          {description && <div style={{ marginTop: 5 }}>{description}</div>}
        </div>
        {error && (
          <div role="alert" style={{ marginBottom: 12, padding: 10, borderRadius: 6, background: 'rgba(239,68,68,0.12)', color: '#ef4444', fontSize: 12 }}>
            {error}
          </div>
        )}
        {loading ? (
          <div style={{ padding: 30, color: 'var(--text-muted)', textAlign: 'center' }}>Loading team rosters...</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: 16 }}>
            <PlayerSelection
              title={game?.home_team_name || 'Home Team'}
              players={homePlayers}
              selectedIds={homeSelected}
              onChange={setHomeSelected}
              disabled={saving}
              roleLabel={roleLabel}
            />
            <PlayerSelection
              title={game?.away_team_name || 'Away Team'}
              players={awayPlayers}
              selectedIds={awaySelected}
              onChange={setAwaySelected}
              disabled={saving}
              roleLabel={roleLabel}
            />
          </div>
        )}
        {!loading && (homePlayers.length < 5 || awayPlayers.length < 5) && (
          <div role="alert" style={{ marginTop: 12, color: '#ef4444', fontSize: 12 }}>
            Each team needs at least five eligible players to start or initialize its lineup.
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          {canClose && (
            <button type="button" onClick={onClose} disabled={saving} style={buttonStyle('gray')}>
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={!isReady || loading || saving}
            onClick={() => onConfirm?.({ home: homeSelected, away: awaySelected })}
            style={buttonStyle('orange', !isReady || loading || saving)}
          >
            {saving ? 'Saving...' : confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}

function buttonStyle(color, disabled = false) {
  return {
    padding: '9px 14px',
    border: color === 'gray' ? '1px solid var(--border)' : 'none',
    borderRadius: 6,
    background: color === 'gray' ? 'var(--bg-panel)' : '#f97316',
    color: color === 'gray' ? 'var(--text)' : '#fff',
    fontSize: 12,
    fontWeight: 700,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
  }
}
