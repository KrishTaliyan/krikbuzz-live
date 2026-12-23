// Colours for the demo teams (looked up by team name, which is what each ball carries).
const TEAM_STYLES = {
  'Bengaluru Blazers': { code: 'BLZ', color: '#ff8a3d' },
  'Kolkata Comets': { code: 'KOC', color: '#a78bfa' },
};

export function teamStyle(teamName) {
  return TEAM_STYLES[teamName] ?? { code: teamName.slice(0, 3).toUpperCase(), color: '#b4bcc8' };
}
