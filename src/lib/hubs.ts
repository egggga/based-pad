export interface HubType {
  id: string;
  name: string;
  match: string[];
  noteKey?: 'ev3';
}

// Список из Pybricks Code (src/components/hubPicker), в том порядке, в котором он показан в UI.
export const HUB_TYPES: HubType[] = [
  { id: 'movehub', name: 'BOOST Move Hub', match: ['move', 'boost'] },
  { id: 'cityhub', name: 'City Hub', match: ['city'] },
  { id: 'technichub', name: 'Technic Hub', match: ['technic'] },
  { id: 'primehub', name: 'SPIKE Prime Hub', match: ['prime', 'spike'] },
  { id: 'essentialhub', name: 'SPIKE Essential Hub', match: ['essential'] },
  { id: 'inventorhub', name: 'MINDSTORMS Robot Inventor Hub', match: ['inventor', 'mindstorms'] },
  { id: 'ev3', name: 'MINDSTORMS EV3', match: ['ev3'], noteKey: 'ev3' },
];

export function matchesHubType(hubName: string, hubType: string, type: HubType): boolean {
  const text = `${hubName} ${hubType}`.toLowerCase();
  return type.match.some(part => text.includes(part));
}
