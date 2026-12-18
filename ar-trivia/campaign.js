export const roundTypes = {
  book: ['quiz'],
  bot: ['quiz', 'memory'],
  stamp: ['quiz', 'files', 'files'],
  projector: ['quiz', 'focus'],
  umbrella: ['quiz', 'wind', 'wind'],
  cap: ['silhouette', 'stage', 'balance', 'quiz'],
  bus: ['bell', 'bell'],
  card: ['badge', 'badge'],
};

const extraChoices = {
  book: ['Pusat Terbitan Abdul Razak'],
  bot: ['MyAlumni UiTM', 'MyAlumni UiTM'],
  stamp: ['MyAlumni UiTM', 'Perpustakaan UiTM', 'Institut Tadbiran MARA'],
  projector: ['UPM', 'Alor Setar'],
  umbrella: ['Pejabat Pendaftar', 'Kolej MARA Banting', 'Portal Konvokesyen UiTM'],
  cap: ['Dewan Tunku Abdul Rahman', '2005', '1976'],
  bus: ['iStudent', 'Taklimat perpustakaan dalam talian'],
  card: ['Komputer makmal', 'Resit yuran kolej'],
};

export function campaignQuestion(mission, round) {
  const question = mission.rounds[round];
  if (question.ordered) {
    const names = ['Dewan Latehan RIDA', 'Maktab MARA', 'ITM', 'UiTM'];
    return { ...question, ordered: false, choices: [[0, 1, 2, 3], [1, 0, 2, 3], [0, 2, 1, 3], [0, 1, 3, 2]]
      .map(order => order.map(index => names[index]).join(' → ')) };
  }
  return { ...question, ordered: false, choices: [...question.choices, extraChoices[mission.id][round]] };
}
