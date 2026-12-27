// Events, NPC drivers and the unlock order. Points are course centre lines in metres (x east, z south).
// Courses were found with tests/race.search.cjs in the real height data; medal targets come from AI runs (tests/race.medals.cjs).
// needs = medal points (bronze 1, silver 2, gold 3) that unlock the event. rivals = [driver, skill 0..1]. laps 1 with closed: true is one loop.
// Jump: startS and rampS are metres along the line to the start gate and to the lip. Pads: points are the pads in order, padR the ring radius.
{ globalThis.G ??= {};
// brave: takes jumps faster. push: brakes later and passes closer. All drive the same vehicles as the player.
G.DRIVERS = {
  mira: { name: 'Mira Solano', color: '#e0483e', skill: 0.9, brave: 0.4, push: 0.6, bio: 'Test pilot. Brakes late and rarely slips.' },
  kesi: { name: 'Kesi Adeyemi', color: '#2f7fd6', skill: 0.8, brave: 0.2, push: 0.2, bio: 'Geologist. Knows where the firm ground is.' },
  nadia: { name: 'Nadia Quill', color: '#8a5bd0', skill: 0.7, brave: 0.8, push: 0.4, bio: 'Rally driver. Takes every jump at full speed.' },
  rafa: { name: 'Rafa Lindqvist', color: '#f0a024', skill: 0.6, brave: 0.6, push: 0.8, bio: 'Passes close and holds the inside line.' },
  ilya: { name: 'Ilya Marsh', color: '#2fa36b', skill: 0.5, brave: -0.2, push: 0, bio: 'Engineer. Smooth, and careful with the battery.' },
  tova: { name: 'Tova Greene', color: '#d65fa0', skill: 0.45, brave: 0, push: 0.2, bio: 'Rover driver. Steady on slopes.' },
  otto: { name: 'Otto Brandt', color: '#7b8a99', skill: 0.3, brave: -0.4, push: -0.4, bio: 'Mechanic. Never breaks anything.' },
  juno: { name: 'Juno Park', color: '#36b5c4', skill: 0.2, brave: 0, push: -0.2, bio: 'New to racing. Leaves a lot of room.' }
};
G.EVENTS = [
  { id: 'mars-first', world: 'mars', kind: 'trial', vehicle: 'quad', name: 'First drive', brief: 'Drive the quad bike once around the loop before the time runs out.', needs: 0, laps: 1, rivals: [], unit: 's', medals: {gold: 66, silver: 72, bronze: 100}, closed: true, limit: 300,
    points: [[-259,959],[-282,982],[-308,1003],[-335,1021],[-365,1033],[-397,1029],[-422,1008],[-427,976],[-422,943],[-411,912],[-387,892],[-359,875],[-328,870],[-299,884],[-271,902],[-252,928]] },
  { id: 'mars-land', world: 'mars', kind: 'land', vehicle: 'drone', name: 'Soft landing', brief: 'Fly the drone to the ring and land as close to its middle as you can.', needs: 2, laps: 1, rivals: [], unit: 'm', medals: {gold: 1, silver: 2.5, bronze: 5}, limit: 240, padR: 6,
    points: [[-776,-560],[-863,-678]] },
  { id: 'moon-jump', world: 'moon', kind: 'jump', vehicle: 'quad', name: 'Long jump', brief: 'Speed up in the light gravity, jump off the rise and land on your wheels.', needs: 3, laps: 1, rivals: [], unit: 'm', medals: {gold: 12, silver: 9, bronze: 7}, limit: 120, startS: 12, rampS: 226, runout: 12, width: 20,
    points: [[490,715],[414,791],[339,866],[263,941]] },
  { id: 'mars-delta', world: 'mars', kind: 'race', vehicle: 'quad', name: 'Old river delta', brief: 'Race one lap over the rock shelves of a river delta that dried up long ago.', needs: 4, laps: 1, rivals: [['kesi',0.62],['tova',0.12],['otto',0.04],['juno',0]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: true, limit: 600,
    points: [[-220,780],[-251,770],[-282,762],[-314,755],[-343,741],[-371,725],[-403,723],[-433,734],[-464,744],[-494,758],[-518,779],[-537,805],[-539,837],[-521,864],[-502,890],[-485,918],[-468,945],[-456,976],[-441,1004],[-419,1028],[-393,1047],[-362,1039],[-335,1023],[-308,1003],[-283,983],[-259,961],[-238,937],[-217,912],[-197,887],[-178,860],[-160,833],[-160,803],[-189,790]] },
  { id: 'titan-parcels', world: 'titan', kind: 'deliver', vehicle: 'drone', name: 'Two parcels', brief: 'Land on each ring in turn to load a parcel, deliver it, and then do the same with a second one.', needs: 5, laps: 1, rivals: [], unit: 's', medals: {gold: 149, silver: 165, bronze: 235}, limit: 480, padR: 6,
    points: [[563,721],[476,672],[409,747],[476,672],[563,721]] },
  { id: 'moon-quad', world: 'moon', kind: 'trial', vehicle: 'quad', name: 'Valley loop', brief: 'Drive the quad around the valley loop, and brake early because grip is low.', needs: 8, laps: 1, rivals: [], unit: 's', medals: {gold: 107, silver: 119, bronze: 170}, closed: true, limit: 300,
    points: [[51,746],[58,715],[70,685],[87,658],[108,634],[135,639],[158,662],[178,686],[188,717],[190,749],[186,780],[171,808],[150,833],[124,851],[93,852],[67,834],[48,809],[45,777]] },
  { id: 'mars-rings', world: 'mars', kind: 'dronerace', vehicle: 'drone', name: 'Cliff rings', brief: 'Race the drone through every ring along the edge of the delta.', needs: 11, laps: 1, rivals: [['ilya',0.66],['mira',0.26],['juno',0.1]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: true, limit: 600, agl: 7,
    points: [[-516,53],[-548,24],[-585,1],[-623,-21],[-662,-20],[-676,21],[-676,64],[-662,105],[-645,146],[-617,175],[-575,163],[-542,135],[-524,95]] },
  { id: 'titan-quad', world: 'titan', kind: 'race', vehicle: 'quad', name: 'Dark dunes', brief: 'Race one lap over dark dunes where you weigh one seventh as much as on Earth.', needs: 12, laps: 1, rivals: [['mira',0.7],['kesi',0.26],['juno',0.16],['otto',0.06]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: true, limit: 600,
    points: [[306,-987],[319,-1016],[328,-1046],[330,-1077],[320,-1107],[301,-1131],[278,-1153],[253,-1172],[223,-1179],[192,-1173],[164,-1159],[142,-1136],[130,-1108],[125,-1077],[128,-1045],[138,-1015],[152,-988],[173,-964],[198,-946],[229,-945],[261,-948],[289,-960]] },
  { id: 'earth-parcels', world: 'earth', kind: 'deliver', vehicle: 'drone', name: 'Desert delivery', brief: 'Load two parcels at the first ring, then land one on each of the next two rings.', needs: 14, laps: 1, rivals: [], unit: 's', medals: {gold: 100, silver: 115, bronze: 165}, limit: 360, padR: 5, loads: 1,
    points: [[614,-1140],[803,-1271],[960,-1217],[1011,-1040]] },
  { id: 'moon-buggy', world: 'moon', kind: 'race', vehicle: 'buggy', name: 'Crater run', brief: 'Race one lap around the craters of the Apollo 17 valley.', needs: 15, laps: 1, rivals: [['nadia',0.72],['ilya',0.2],['tova',0.06],['juno',0]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: true, limit: 600,
    points: [[-623,-296],[-601,-273],[-578,-250],[-555,-226],[-536,-200],[-538,-170],[-563,-150],[-591,-134],[-619,-117],[-650,-109],[-678,-125],[-701,-148],[-724,-171],[-749,-194],[-772,-219],[-776,-250],[-756,-277],[-731,-301],[-705,-322],[-675,-332],[-645,-320]] },
  { id: 'titan-down', world: 'titan', kind: 'trial', vehicle: 'buggy', name: 'Down the great dune', brief: 'Drive the buggy down from the top of a dune to the finish as fast as you can.', needs: 16, laps: 1, rivals: [], unit: 's', medals: {gold: 142, silver: 165, bronze: 235}, closed: false, limit: 300, startS: 54,
    points: [[748,-36],[721,-53],[696,-73],[672,-96],[650,-119],[630,-144],[621,-175],[620,-207],[620,-239],[621,-271],[620,-303],[611,-334],[601,-365],[604,-397],[620,-425],[641,-449],[663,-472],[684,-497],[700,-525],[712,-555],[720,-586],[724,-618],[728,-650],[741,-679],[761,-704],[784,-728],[806,-750],[829,-773],[852,-796]] },
  { id: 'mars-jump', world: 'mars', kind: 'jump', vehicle: 'buggy', name: 'Shelf jump', brief: 'Speed up across the sand, jump off the rock shelf and land upright.', needs: 18, laps: 1, rivals: [], unit: 'm', medals: {gold: 16.5, silver: 14, bronze: 10}, limit: 90, startS: 12, rampS: 198, runout: 12, width: 20,
    points: [[-1009,-760],[-901,-725],[-793,-690],[-685,-655]] },
  { id: 'earth-rings', world: 'earth', kind: 'dronerace', vehicle: 'drone', name: 'Ridge rings', brief: 'Race the drone through the rings as they climb and drop over the dune ridges.', needs: 19, laps: 1, rivals: [['nadia',0.74],['ilya',0.45],['mira',0.16],['juno',0.04]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: true, limit: 600, agl: 6,
    points: [[-857,54],[-828,90],[-799,125],[-764,130],[-745,88],[-724,48],[-695,13],[-696,-27],[-731,-57],[-766,-87],[-799,-119],[-839,-133],[-870,-99],[-898,-63],[-910,-21],[-886,18]] },
  { id: 'mars-climb', world: 'mars', kind: 'race', vehicle: 'buggy', name: 'Delta descent', brief: 'Race the buggy from start to finish across the delta slopes.', needs: 21, laps: 1, rivals: [['kesi',0.76],['rafa',0.5],['tova',0.18],['otto',0.06]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: false, limit: 600, startS: 42,
    points: [[604,-492],[579,-512],[555,-533],[530,-554],[502,-570],[471,-578],[439,-580],[407,-580],[375,-583],[345,-594],[322,-616],[303,-642],[283,-667],[261,-691],[237,-712],[213,-733],[187,-753],[157,-760],[131,-742],[109,-718],[87,-695],[64,-672],[42,-650],[19,-627],[-1,-602],[-15,-573],[-21,-541],[-29,-510],[-44,-482],[-63,-456],[-84,-432],[-109,-412],[-139,-400],[-170,-393],[-201,-384],[-232,-376],[-264,-372],[-296,-372],[-329,-372],[-361,-374],[-393,-372],[-422,-359],[-448,-340],[-476,-324]] },
  { id: 'moon-sprint', world: 'moon', kind: 'race', vehicle: 'buggy', name: 'Long shadow sprint', brief: 'Race from the start line to the finish line across the valley floor.', needs: 22, laps: 1, rivals: [['mira',0.76],['nadia',0.45],['ilya',0.08],['otto',0]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: false, limit: 600, startS: 42,
    points: [[1372,-996],[1346,-977],[1320,-958],[1294,-940],[1266,-924],[1235,-918],[1207,-932],[1176,-942],[1145,-947],[1113,-947],[1081,-943],[1054,-926],[1034,-901],[1015,-876],[994,-851],[973,-827],[949,-806],[919,-794],[887,-786],[855,-780],[823,-780],[793,-774],[770,-756],[750,-732],[727,-709],[700,-689],[669,-675],[637,-671]] },
  { id: 'titan-land', world: 'titan', kind: 'land', vehicle: 'drone', name: 'Small ring', brief: 'Land the drone on a small ring in thick, slow air.', needs: 23, laps: 1, rivals: [], unit: 'm', medals: {gold: 0.6, silver: 1.4, bronze: 3}, limit: 240, padR: 3,
    points: [[-574,838],[-689,706]] },
  { id: 'mars-final', world: 'mars', kind: 'race', vehicle: 'buggy', name: 'Jezero final', brief: 'Win the last race over two laps of Jezero crater against five rivals.', needs: 26, laps: 2, rivals: [['mira',0.88],['kesi',0.62],['nadia',0.12],['rafa',0.06],['ilya',0.02]], unit: 'place', medals: {gold: 1, silver: 2, bronze: 3}, closed: true, limit: 600, grid: 2,
    points: [[1011,740],[1044,742],[1075,749],[1105,761],[1124,786],[1118,817],[1104,847],[1094,877],[1081,907],[1057,928],[1028,944],[1001,961],[974,979],[944,989],[916,980],[905,949],[898,918],[887,888],[876,857],[872,825],[882,795],[900,768],[917,741],[947,734],[979,739]] },
  { id: 'mars-free', world: 'mars', kind: 'free', vehicle: 'quad', vehicles: ['quad', 'buggy', 'drone'], name: 'Free roam', brief: 'Drive wherever you like, with no clock and no rivals.', needs: 0, laps: 0, rivals: [], unit: null, medals: null, start: [-250,900], yaw: 0,
    points: [] },
  { id: 'moon-free', world: 'moon', kind: 'free', vehicle: 'quad', vehicles: ['quad', 'buggy'], name: 'Free roam', brief: 'Drive wherever you like, with no clock and no rivals.', needs: 0, laps: 0, rivals: [], unit: null, medals: null, start: [0,0], yaw: 0,
    points: [] },
  { id: 'earth-free', world: 'earth', kind: 'free', vehicle: 'quad', vehicles: ['quad', 'buggy', 'drone'], name: 'Free roam', brief: 'Drive wherever you like, with no clock and no rivals.', needs: 0, laps: 0, rivals: [], unit: null, medals: null, start: [-420,-360], yaw: 0,
    points: [] },
  { id: 'titan-free', world: 'titan', kind: 'free', vehicle: 'quad', vehicles: ['quad', 'buggy', 'drone'], name: 'Free roam', brief: 'Drive wherever you like, with no clock and no rivals.', needs: 0, laps: 0, rivals: [], unit: null, medals: null, start: [520,690], yaw: 0,
    points: [] }
];
}
