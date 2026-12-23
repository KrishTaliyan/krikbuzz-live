// The always-live demo match. Teams and players are fictional.
// The last five players of each team form its bowling attack.
export const DEMO_MATCH = Object.freeze({
  id: 'demo',
  title: 'Bengaluru Blazers vs Kolkata Comets',
  format: 'T20',
  oversPerInnings: 20,
  teams: [
    {
      code: 'BLZ',
      name: 'Bengaluru Blazers',
      players: [
        'Aarav Menon',
        'Ishaan Rao',
        'Vikram Desai',
        'Kunal Bhatt',
        'Siddharth Nair',
        'Manav Joshi',
        'Tejas Kulkarni',
        'Rehan Qureshi',
        'Pranav Hegde',
        'Nikhil Bose',
        'Yash Malhotra',
      ],
    },
    {
      code: 'KOC',
      name: 'Kolkata Comets',
      players: [
        'Arnav Sen',
        'Ritwik Das',
        'Farhan Ali',
        'Sameer Ghosh',
        'Aditya Pillai',
        'Omkar Patil',
        'Dhruv Chatterjee',
        'Jai Banerjee',
        'Harsh Tiwari',
        'Laksh Verma',
        'Neel Mukherjee',
      ],
    },
  ],
});
