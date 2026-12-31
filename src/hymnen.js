// id, Verein(e) für eigene MP3s, Suchbegriff, Wörter im Titel, Wort im Interpreten ('' = egal)
export const songs = [
  [1, ['bayern', 'bochum', 'bielefeld', 'can can'], 'Offenbach Can Can', 'can can', ''],
  [2, ['dortmund', 'bvb'], 'Ole jetzt kommt der BVB Pur Harmony', 'bvb', 'pur harmony'],
  [3, ['leverkusen'], 'ATC Around the World La La La', 'around the world', 'atc|a touch of class'],
  [4, ['frankfurt'], 'Leichte Kavallerie Ouvertüre Suppé', 'kavallerie|cavalry', ''],
  [5, ['freiburg'], 'I Will Survive Hermes House Band', 'i will survive', 'hermes house band'],
  [6, ['mainz'], 'Narrhallamarsch', 'narrhalla', ''],
  [7, ['leipzig', 'elversberg', 'hannover'], 'Freed from Desire Gala', 'freed from desire', 'gala'],
  [8, ['bremen', 'werder'], "I'm Gonna Be 500 Miles Proclaimers", '500 miles', 'proclaimers'],
  [9, ['stuttgart', 'vfb'], 'Bro Hymn Pennywise', 'bro hymn', 'pennywise'],
  [10, ['gladbach', 'heidenheim'], 'Maria I Like It Loud Scooter', 'maria', 'scooter'],
  [11, ['augsburg'], 'Eine Insel mit zwei Bergen Augsburger Puppenkiste', 'insel mit zwei bergen|lummerland', ''],
  [12, ['hoffenheim'], 'Sieben Tage lang Bots', 'sieben tage lang|7 tage lang', 'bots'],
  [13, ['koln', 'koeln'], 'Trömmelche Räuber', 'trommelche', ''],
  [14, ['hamburg', 'hsv'], 'One Always Hardcore Scooter', 'always hardcore', 'scooter'],
  [15, ['schalke'], 'Blau und weiß ein Leben lang Schalke', 'ein leben lang', ''],
  [16, ['paderborn'], 'Hermann Löns die Heide brennt', 'heide brennt|hermann lons', ''],
  [17, ['hertha'], 'Hertha Lied ei ei ei', 'hertha', 'ete|fans'],
  [18, ['wolfsburg'], 'Rama Lama Ding Dong Rocky Sharpe', 'rama lama', 'rocky sharpe'],
  [19, ['nurnberg', 'nuernberg'], 'Sex on Fire Kings of Leon', 'sex on fire', 'kings of leon'],
  [20, ['dresden'], 'Ole Ole Ole SGD Dolly D', 'ole', 'dolly d'],
  [21, ['pauli'], 'Song 2 Blur', 'song 2', 'blur'],
  [22, ['darmstadt'], 'Die Sonne scheint Alberto Colucci', 'sonne scheint', 'colucci'],
  [23, ['braunschweig'], 'Come On Come On Sweety Glitter', 'come on', 'sweety glitter'],
  [24, ['kiel'], 'Nellie the Elephant Toy Dolls', 'nellie the elephant', 'toy dolls'],
  [25, ['cottbus'], 'Energie Ole Achim Mentzel', 'energie', 'mentzel'],
  [26, ['furth', 'fuerth'], 'Kleeblatthymne Travelling Playmates', 'kleeblatt', ''],
  [27, ['karlsruhe', 'ksc'], 'Bizet Carmen Overture Prelude', 'carmen', ''],
].map(([id, files, q, t, a]) => ({ id, files, q, t, a }));

export const norm = (s = '') =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
