// Our own drawings for products without a photo. Each one is put together from the words of the product:
// what it is packed in, what is inside, and a colour. Nothing is taken from the shops' photos or labels.
const plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
const P = (d, fill, more) => ['path', { d, fill, ...more }]
const C = (cx, cy, r, fill) => ['circle', { cx, cy, r, fill }]
const E = (cx, cy, rx, ry, fill, turn) => ['ellipse', { cx, cy, rx, ry, fill, ...(turn ? { transform: `rotate(${turn} ${cx} ${cy})` } : {}) }]
const R = (x, y, width, height, rx, fill) => ['rect', { x, y, width, height, rx, fill }]
const L = (d, stroke, w = 2) => P(d, 'none', { stroke, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })
const GREEN = '#4c9a45', DARK = '#2f6f35', BROWN = '#8a5a33', CREAM = '#fff6e0', INK = '#4b4038'
const leaf = (x, y) => P(`M${x} ${y}q1-6 7-6q0 6-7 6Z`, GREEN)
const round = (a, b, more = []) => [C(12, 13, 9, a), E(9, 10, 2.6, 1.8, b, -35), ...more]

const BEEF = [P('M3 11Q4 3 13 4q9 1 8 9q-1 8-8 7q-3 0-4-3q-6 0-6-6Z', '#c2453f'), P('M6 11q1-5 7-4q5 1 5 5t-5 5q-2-1-2-3q-5 1-5-3Z', '#e07a70'), C(13, 11, 1.800, CREAM)]

/** What is inside, drawn in a 24 × 24 box: [words, drawing, colour of the pack]. The first match wins. */
const INSIDE = [
  ['gato|felin', [E(12, 16, 5.5, 4.5, INK), C(5.5, 10, 2.3, INK), C(10, 6.5, 2.4, INK), C(14.5, 6.5, 2.4, INK), C(18.8, 10, 2.3, INK)], '#b58ad1'],
  ['perro|canin|cachorro', [P('M6 9a3 3 0 1 1 3-3l9 9a3 3 0 1 1-3 3L6 9Z', CREAM), C(5, 8.5, 3, CREAM), C(8.5, 5, 3, CREAM), C(19, 15.5, 3, CREAM), C(15.5, 19, 3, CREAM), L('M8 8l8 8', CREAM, 5)], '#d98a4b'],
  ['dentifric|dental|enjuague|bucal', [P('M5 9q0-6 7-4q7-2 7 4q0 4-2 6l-1 6q-1 2-2-1l-1-4h-2l-1 4q-1 3-2 1l-1-6q-2-2-2-6Z', '#fff')], '#3aa6c9'],
  ['panal|bebe|infantil|biberon|potito|papilla', [C(12, 13, 8, '#ffd9b8'), C(9, 12, 1.1, INK), C(15, 12, 1.1, INK), L('M9.5 16q2.5 2 5 0', INK, 1.4), L('M12 5q3-3 3 0', BROWN, 1.6)], '#8fc7e8'],
  ['ropa|detergente|suavizante|quitamanchas|colada', [P('M8 4l-6 4 3 4 2-1v10h10V11l2 1 3-4-6-4q-4 4-8 0Z', '#fff')], '#3f7fd0'],
  ['lavavajillas|vajilla', [C(12, 13, 9, '#fff'), C(12, 13, 5.5, '#d8ebf5'), L('M18 3v4M16 5h4', '#fff', 1.6)], '#39a9a0'],
  ['wc|inodoro|lejia|limpiador|limpiacristales|friegasuelos|quitagrasa|desinfect|amoniaco|antical|multiusos|limpia', [P('M12 2l2.200 6.800L21 11l-6.800 2.200L12 20l-2.200-6.800L3 11l6.800-2.200Z', '#fff'), C(19, 19, 2, '#fff'), C(5, 4, 1.600, '#fff')], '#2fa3c4'],
  ['champu|capilar|cabello|acondicionador|laca|tinte', [L('M6 21q-3-9 2-17M11 21q-3-9 2-17M16 21q-3-9 2-17', '#7a4a2a', 2.600)], '#c77fb5'],
  ['aloe', [P('M12 22Q3 14 6 4q6 6 6 18Z', GREEN), P('M12 22q9-8 6-18q-6 6-6 18Z', '#6cb85f'), P('M12 22q-3-11 0-20q3 9 0 20Z', DARK)], '#8fcf8a'],
  ['tomate|ketchup|salmorejo|gazpacho|bolonesa', round('#dc3b2e', '#f28b7c', [P('M12 6l-5-2 4-.500L12 1l1 2.5 4 .500Z', GREEN)]), '#d9473a'],
  ['fresa|frutos rojos|frambues|moras?\\b|arandan', [P('M12 22Q2 15 4 8q8-4 16 0q2 7-8 14Z', '#e0364a'), P('M4 8q4-5 8-3q4-2 8 3q-4 1-5 3l-3-3-3 3q-1-2-5-3Z', GREEN), C(9, 13, .8, CREAM), C(14.5, 13, .8, CREAM), C(12, 17, .8, CREAM)], '#f08aa0'],
  ['cereza|picota', [C(7, 17, 5, '#b3202f'), C(17, 17, 5, '#c92a3a'), L('M7 12Q9 5 16 3q-2 5 1 9', GREEN, 1.600)], '#d8596a'],
  ['naranja|mandarina|clementin', round('#f28a1c', '#ffc37a', [leaf(12, 5)]), '#f5a545'],
  ['limon|citric|lima\\b', [E(12, 13, 9.5, 7, '#f5d22e', -25), E(9, 10.5, 2.600, 1.5, '#fdf0a0', -25), leaf(15, 6)], '#f0d048'],
  ['pomelo|granada', round('#d8433f', '#f39a8f', [P('M10 5l-1-3 3 1 3-1-1 3Z', '#a92f2d')]), '#e0706a'],
  ['melocoton|albaricoque|nectarina|paraguay|mango|papaya', round('#f6a25a', '#fcd0a0', [L('M12 4q-4 8 0 17', '#e07f3c', 1.400), leaf(12, 5)]), '#f6b06c'],
  ['manzana', [P('M12 7q4-3 7 0q4 6-2 13q-2 2-5 1q-3 1-5-1Q1 13 5 7q3-3 7 0Z', '#cf3a34'), L('M12 7q0-3 1-5', BROWN, 1.600), leaf(13, 5)], '#a8c84f'],
  ['pera\\b|peras\\b', [P('M12 4q4 0 4 5q5 4 3 9q-2 4-7 4t-7-4q-2-5 3-9q0-5 4-5Z', '#b9cc45'), L('M12 5l1-4', BROWN, 1.600)], '#c5d36a'],
  ['platano|banana', [P('M4 6q2 12 17 11q1 3-3 4Q3 23 2 8Z', '#f3cb2f'), P('M4 6l-2 2 1-4 2-1Z', BROWN)], '#f5d65a'],
  ['pina\\b|tropical', [E(12, 15, 6, 8, '#eaa92c'), L('M7.5 12l8 7M16.5 12l-8 7', '#b97b18', 1), P('M12 8Q6 7 6 2q4 1 5 4l1-5 1 5q1-3 5-4q0 5-6 6Z', GREEN)], '#f2c14a'],
  ['uva|mosto|pasas', [C(8, 9, 3.200, '#7a4a9c'), C(14, 9, 3.200, '#8c5ab0'), C(11, 14, 3.200, '#6b3f8c'), C(17, 13, 3.200, '#7a4a9c'), C(14, 19, 3.200, '#8c5ab0'), L('M11 6l2-4', BROWN, 1.600)], '#a57bc2'],
  ['sandia', [P('M2 8h20a10 10 0 0 1-20 0Z', '#3f8f45'), P('M4.5 8h15a7.5 7.5 0 0 1-15 0Z', '#e8505b'), C(9, 11, .9, INK), C(14, 11, .9, INK)], '#e8707a'],
  ['melon', [E(12, 13, 10, 7.5, '#8fae4c'), L('M4 11q8-5 16 0M3 14q9 5 18 0', '#64843a', 1)], '#c9d77a'],
  ['kiwi', [C(12, 12, 9.5, '#7d5a35'), C(12, 12, 8, '#8cc152'), E(12, 12, 2.5, 3, CREAM), C(8, 10, .7, INK), C(16, 10, .7, INK), C(8, 15, .7, INK), C(16, 15, .7, INK)], '#a9cf6c'],
  ['coco\\b', [C(12, 12, 9.5, '#6f4a2c'), C(12, 13, 7, '#fff')], '#d9c7ae'],
  ['aguacate|guacamole', [P('M12 2q5 2 6 9q2 11-6 11T6 11q1-7 6-9Z', '#3f7a3c'), P('M12 5q3 2 4 7q1 7-4 7t-4-7q1-5 4-7Z', '#d8e08a'), C(12, 15, 2.800, BROWN)], '#8dbb5a'],
  ['zanahoria', [P('M5 21Q8 9 14 7l4 4q-3 7-13 10Z', '#ef7f24'), P('M15 9q0-6 3-7l1 3 3 0q0 4-6 5Z', GREEN)], '#f2a05a'],
  ['pimiento|piquillo|jalapen|chili|guindilla|tex mex|picante', [P('M12 7q9-3 8 5q-1 9-5 10q-3 0-3-1q0 1-3 1Q5 21 4 12q-1-8 8-5Z', '#cc2f28'), L('M12 8q-1-4 2-6', GREEN, 2.400)], '#dd5a44'],
  ['cebolla|ajo\\b|ajos\\b|puerro|all i oli|alioli', [P('M12 3q1 4 6 7q5 6-1 11H7q-6-5-1-11q5-3 6-7Z', '#f1dfc3'), L('M12 8q-4 5-2 12M12 8q4 5 2 12', '#c9a878', 1)], '#d9b98a'],
  ['patata|boniato|batata', [E(12, 13, 10, 7, '#c99a54', -15), C(8, 13, .8, BROWN), C(14, 10, .8, BROWN), C(15, 15, .8, BROWN)], '#f0c14a'],
  ['champinon|seta|trufa|boletus|portobello', [R(9, 11, 6, 10, 2.5, '#f3e6d2'), P('M2 13q1-10 10-10t10 10Z', '#a9764a')], '#b98f68'],
  ['brocoli|coliflor|romanesco', [L('M12 22v-8M12 17l-5-4M12 17l5-4', '#8dbb5a', 3), C(6, 10, 4.5, DARK), C(12, 7, 5, GREEN), C(18, 10, 4.5, DARK)], '#79b268'],
  ['pepin|calabacin|pepino', [E(12, 12, 11, 4, '#4f9142', -40), L('M6 16l10-9', '#8fc47c', 1.200)], '#8fbb5e'],
  ['guisante|judia verde|judias verdes|edamame', [P('M2 10q10 12 20 0q-1 11-10 11T2 10Z', GREEN), C(7, 14, 2.200, '#a5d68a'), C(12, 16, 2.200, '#a5d68a'), C(17, 14, 2.200, '#a5d68a')], '#86bf6a'],
  ['berenjena', [P('M16 6q6 6 1 12T5 20q-4-5 2-9t9-5Z', '#5b2f6e'), P('M14 7q0-3 4-5l1 3 3 1q-3 4-6 3Z', GREEN)], '#8a62a0'],
  ['maiz|palomita', [E(12, 12, 5, 9.5, '#f4c42e'), L('M9 7h6M8 11h8M8 15h8', '#d79c17', 1), P('M12 23Q3 20 5 9q5 4 7 14Zq9-3 7-14q-5 4-7 14Z', GREEN)], '#f3cc4c'],
  ['aceituna|aceite de oliva|oliva', [L('M3 5q9 0 17 8', DARK, 1.5), E(9, 13, 4, 5.5, '#7f9a35', 20), E(17, 17, 3.5, 5, '#95ad45', -10), leaf(12, 7)], '#a8b04a'],
  ['girasol', [C(12, 12, 10, '#f4b927'), C(12, 12, 5, '#6b4423')], '#f2cd55'],
  ['gamba|langostin|marisco|cigala|crustace|surimi|cangrejo', [L('M18 5Q6 3 6 12t10 8', '#f0785a', 5.5), L('M7 9l4 1M6.5 14l4-1M10 18.500l2-3', '#fbd0bf', 1), L('M18 5q4-1 4-4', '#c9553b', 1.200)], '#f29a80'],
  ['mejillon|almeja|berberech|ostra|vieira', [P('M12 21Q1 16 3 6q9-7 18 0q2 10-9 15Z', '#3d4766'), L('M12 20L7 6M12 20V4M12 20l5-14', '#8b97bd', 1)], '#6f8bb5'],
  ['calamar|pulpo|sepia|chipiron', [P('M6 11q0-9 6-9t6 9v3H6Z', '#c98aa5'), L('M7 14v6M10.300 14v8M13.700 14v8M17 14v6', '#c98aa5', 2.200), C(10, 10, 1, INK), C(14, 10, 1, INK)], '#d9a5ba'],
  ['atun|sardin|salmon|merluza|bacalao|pescad|caballa|boqueron|anchoa|dorada|lubina|trucha|panga|melva|pez|lenguado|fletan', [P('M2 12q8-9 15-1l5-4v10l-5-4q-7 8-15-1Z', '#6b9fc4'), C(6.5, 11, 1.200, '#fff'), L('M10 9q2 3 0 6', '#3f7096', 1.200)], '#6fa8d0'],
  ['pollo|pavo|alitas|nugget', [P('M9 14Q5 6 12 3q8-1 9 5q0 8-9 9Z', '#cf8f45'), L('M9 15l-5 5', CREAM, 3.5), C(3.5, 19, 1.900, CREAM), C(5, 20.800, 1.900, CREAM)], '#eab464'],
  ['huevo', [P('M12 2q8 8 7 13a7 7 0 0 1-14 0q-1-5 7-13Z', '#e9b98a')], '#e8c49a'],
  ['jamon|paleta|lacon|cecina|lomo embuchado|fiambre|york', [P('M8 5q10-5 13 3q1 8-8 9l-7 4-2-2 2-5Q3 9 8 5Z', '#b5433c'), P('M10 7q7-3 8 2q0 5-6 5q-5-3-2-7Z', '#d9736a'), L('M12 9q3-1 4 1', '#f6cfc6', 1.300)], '#c9655c'],
  ['chorizo|salchich|fuet|sobrasada|morcilla|frankfurt|longaniza|butifarra|embutido|salami|mortadela|espetec', [L('M5 18Q14 18 18 6', '#a83a2c', 7), L('M8 15.500q5-1 8-7', '#d9715d', 1.400), C(4, 20, 1.200, BROWN), C(19, 3.5, 1.200, BROWN)], '#c65c48'],
  ['hamburgues|burger', [P('M2 10q1-7 10-7t10 7Z', '#dca055'), R(2, 11, 20, 2.5, 1, GREEN), R(2, 14, 20, 3, 1, '#7a3f28'), P('M2 18h20q0 4-4 4H6q-4 0-4-4Z', '#dca055')], '#d98a5a'],
  ['ternera|vacuno|cerdo|entrecot|cordero|bacon|panceta|anojo|pate|foie|higado|albondiga|kebab', BEEF, '#d0655c'],
  ['carne|filete|chuleta|costilla|solomillo|lomo|secreto|escalop', BEEF, '#d0655c', 1],
  ['pizza', [P('M2 5q10-5 20 0L12 23Z', '#f2c14e'), P('M2 5q10-5 20 0l-1 2.500Q12 3 3 7.500Z', '#c98743'), C(9, 10, 1.900, '#c8372d'), C(14.5, 11, 1.900, '#c8372d'), C(12, 16, 1.700, '#c8372d')], '#e2704a'],
  ['miel\\b', [P('M12 2l8.5 5v10L12 22l-8.5-5V7Z', '#f0a81e'), P('M12 7q5 5 3 8a3.5 3.5 0 0 1-6 0q-2-3 3-8Z', '#ffd97a')], '#f0b63c'],
  ['cafe|capuchino|cappuccino|espresso|descafeinado', [E(9, 13, 5, 7.5, '#5f3a20', 25), L('M11 7q-4 6-4 12', '#a8764a', 1.300), E(17, 11, 4, 6, '#74492a', -20), L('M16 6q2 5 2 10', '#b98a5c', 1.200)], '#8d6242'],
  ['almendra|semillas|avellana|nuez|nueces|cacahuete|pistacho|anacardo|frutos secos|pipas|turron|coctel', [P('M8 3q8 5 6 13q-3 5-8 2Q2 11 8 3Z', '#b47840'), L('M8 6q3 6 1 12', '#8a5527', 1), P('M17 8q6 5 4 10q-3 4-6 1q-2-5 2-11Z', '#cc9354')], '#d9ac6c'],
  ['chocolate|cacao|bombon|brownie|trufad|avellanas', [R(3, 4, 18, 16, 2, '#5d3621'), L('M9 4v16M15 4v16M3 9.500h18M3 14.800h18', '#865236', 1.200)], '#84513a'],
  ['vainilla|natilla|flan|crema catalana', [P('M5 9h14l2 11H3Z', '#f3cf6b'), P('M5 9q7-4 14 0l.500 3q-7 4-15 0Z', '#a8602a')], '#f3d98a'],
  ['galleta|cookie|barquillo|bizcocho|magdalena|bolleria|croissant|gofre|muffin|pastel|tarta|rosc|panettone|polvoron|mantecado', [C(12, 12, 10, '#d9a05a'), C(8, 9, 1.700, '#5d3621'), C(14.5, 8, 1.700, '#5d3621'), C(16, 14, 1.700, '#5d3621'), C(10, 15.5, 1.700, '#5d3621')], '#e0a868'],
  ['pan\\b|barra|baguette|tosta|hogaza|chapata|picos|biscote|bagel|panecillo|mollete|tortilla.* trigo', [P('M4 10Q3 4 12 4t8 6q0 3-2 3v7H6v-7q-2 0-2-3Z', '#d69a52'), P('M7 10q0-3.5 5-3.500T17 10q0 2-1.5 2v5.500h-7V12Q7 12 7 10Z', '#f3d7a3')], '#dfae6e'],
  ['pasta\\b|tortellon|gnocchi|espagueti|macarron|fideo|tallarin|lasan|ravioli|tortellini|noodle|fusilli|penne|helices', [L('M3 7q4-4 8 0t8 0M3 13q4-4 8 0t8 0M3 19q4-4 8 0t8 0', '#f3cf6b', 3.200)], '#e9b44a'],
  ['arroz|paella|sushi|quinoa|cuscus', [P('M2 12h20q0 9-7 10H9q-7-1-7-10Z', '#4f86b8'), P('M4 12Q5 5 12 5t8 7Z', '#fff'), L('M8 9l1.5-.800M12 8l1.5.800M15 10l1 .500', '#d5cdbd', 1.200)], '#e8dcc0'],
  ['garbanzo|lenteja|alubia|judia|legumbre|frijol|hummus|soja', [E(7, 9, 4, 3.200, '#c98f4c', -20), E(16, 8, 4, 3.200, '#b5763a', 20), E(11, 16, 4, 3.200, '#d6a263'), E(19, 16, 3.5, 3, '#c98f4c', 30)], '#d3a060'],
  ['cereal|avena|trigo|integral|harina|muesli|copos|centeno|espelta|maicena|levadura|salvado', [L('M12 22V6', '#b98325', 1.600), E(12, 4.5, 2, 3.5, '#e2ad3b'), E(8, 9, 2, 3.5, '#e2ad3b', -35), E(16, 9, 2, 3.5, '#e2ad3b', 35), E(8, 14.5, 2, 3.5, '#e2ad3b', -35), E(16, 14.5, 2, 3.5, '#e2ad3b', 35)], '#e3c07c', 1],
  ['queso|mozzarella|gouda|cheddar|parmesano|emmental|havarti|edam|feta|burrata', [P('M2 14L15 4q7 2 7 10Z', '#f6cf55'), R(2, 14, 20, 7, 1, '#eeb93a'), C(8, 17.5, 1.5, '#cf9422'), C(16, 17, 1.900, '#cf9422'), C(14, 10, 1.600, '#d9a42f')], '#f3cd62'],
  ['ensalada|lechuga|espinaca|rucula|canonigo|col\\b|repollo|acelga|kale|perejil|albahaca|oregano|hierba|especia|verdura|menestra|vegetal|esparrago|alcachofa|apio', [P('M12 22Q1 18 3 8q3-1 4 0q1-6 5-6t5 6q1-1 4 0q2 10-9 14Z', '#6cb85f'), L('M12 21V8M12 14l-4-3M12 17l5-4', '#d3efc4', 1.300)], '#7dbb68', 1],
  ['te\\b|infusion|manzanilla|poleo|menta|tila\\b', [P('M3 9h14v5q0 7-7 7t-7-7Z', '#fff'), L('M17 11q5-1 4 3t-5 2.5', '#fff', 1.800), L('M7 6q-2-2 0-4M12 6q-2-2 0-4', '#fff', 1.5)], '#8bbf8f', 1],
  ['cerveza|malta', [R(4, 8, 12, 14, 2, '#f0ae2c'), L('M16 11h4v7h-4', '#f7d98c', 2), C(6, 7, 3, '#fff'), C(10.5, 5.5, 3.5, '#fff'), C(14.5, 7, 3, '#fff')], '#d9a53a'],
  ['cola\\b|refresco|gaseosa|tonica|soda|energetic|isotonic|energy', [C(7, 16, 4, '#fff'), C(16, 11, 5, '#fff'), C(8, 6, 2.600, '#fff'), C(17, 20, 2, '#fff')], '#c24b45'],
  ['helado|cono|polo', [P('M7 11h10l-5 12Z', '#d99c55'), C(12, 7.5, 5.800, '#f6b6c4'), C(8.5, 9.5, 3, '#fbe3b8')], '#8fc9e0'],
  ['azucar|sal\\b|edulcorante|stevia', [P('M4 8l8-4 8 4v9l-8 5-8-5Z', '#fff'), L('M4 8l8 4 8-4M12 12v10', '#c9d5de', 1.200)], '#a9c4d8', 1],
  ['yogur|leche|nata\\b|mantequilla|kefir|cuajada|lacteo|batido|bifidus|margarina|postre', [P('M12 2q8 9 7 14a7 7 0 0 1-14 0q-1-5 7-14Z', '#fff'), L('M8.5 16q.500 3 3 3.5', '#bcd8ec', 1.5)], '#6fb1dc', 1],
  ['agua\\b', [P('M12 2q8 9 7 14a7 7 0 0 1-14 0q-1-5 7-14Z', '#5fb4e5'), L('M8.5 16q.500 3 3 3.5', '#d9f0fc', 1.5)], '#a8d8f0', 1],
  ['sopa|caldo|crema de|pure', [P('M2 11h20q0 10-7 11H9q-7-1-7-11Z', '#fff'), E(12, 11, 10, 3, '#e8a23c'), L('M9 6q-2-2 0-4M14 6q-2-2 0-4', '#fff', 1.5)], '#e39a4a', 1],
  ['crema|facial|mascarilla|serum|contorno|hidratante|corporal|gel\\b|jabon|desodorante|colonia|solar|manos|ducha', [C(12, 5.5, 4, '#fff'), C(18, 11, 4, '#fff'), C(16, 18, 4, '#fff'), C(8, 18, 4, '#fff'), C(6, 11, 4, '#fff'), C(12, 12, 3, '#f5cf6b')], '#e3a5b8', 1],
  ['mahonesa|mayonesa|salsa|mostaza|vinagre|curry|aderezo', [P('M12 2q8 9 7 14a7 7 0 0 1-14 0q-1-5 7-14Z', '#f7e3a1')], '#e6bf56', 1],
]
const shine = L('M23 27v22', '#ffffff66', 2.400)
/** What it comes in, drawn in a 64 × 64 box. `c` is the colour and `d` the same one darker. The last value places what is inside. */
const PACKS = {
  suelto: () => [[E(32, 56, 20, 3, '#0000001a')], [10, 8, 1.850]],
  brik: (c, d) => [[P('M18 18l6-10h16l6 10v40H18Z', c), P('M18 18l6-10h16l6 10Z', d), R(24, 5, 16, 4, 1, d), C(38, 13, 3, '#fff')], [20.5, 27, .95]],
  botella: (c, d) => [[P('M27 12h10v7q8 4 8 12v24q0 4-4 4H23q-4 0-4-4V31q0-8 8-12Z', c), R(26, 5, 12, 8, 2, d), R(19, 32, 26, 19, 0, '#ffffff40'), shine], [22.5, 32, .8]],
  garrafa: (c, d) => [[P('M24 12h12v6q12 3 12 13v24q0 4-4 4H20q-4 0-4-4V28q0-7 8-10Z', c), R(23, 5, 14, 8, 2, d), P('M37 24q6 1 6 8h-6Z', '#fff'), R(16, 36, 32, 16, 0, '#ffffff40')], [23, 35, .75]],
  vino: (c, d) => [[P('M28 14h8v9q7 5 7 13v20q0 3-3 3H24q-3 0-3-3V36q0-8 7-13Z', c), R(27, 4, 10, 12, 1.5, d), R(21, 36, 22, 16, 0, CREAM)], [24, 36, .67]],
  lata: (c, d) => [[P('M20 12l3-5h18l3 5v40l-3 6H23l-3-6Z', c), P('M20 12l3-5h18l3 5Z', '#d3d9dd'), P('M20 52l3 6h18l3-6Z', '#b9c1c7'), L('M29 9h6', '#8f999f', 1.600), shine], [21.5, 22, .88]],
  conserva: (c, d) => [[E(32, 48, 24, 8, '#aeb7bd'), R(8, 28, 48, 20, 0, c), E(32, 28, 24, 8, '#d9dfe3'), E(32, 28, 19, 5.5, '#c2cad0'), E(35, 26, 3, 1.5, '#8f999f')], [23.5, 33, .75]],
  tarro: (c, d) => [[P('M18 16h28q4 3 4 8v29q0 5-5 5H19q-5 0-5-5V24q0-5 4-8Z', c), R(17, 7, 30, 9, 2, d), R(14, 27, 36, 23, 0, CREAM)], [22, 28, .84]],
  vaso: (c, d) => [[P('M13 18h38l-5 37q0 4-4 4H22q-4 0-4-4Z', c), E(32, 17, 21, 5, d), E(32, 16, 19, 3.600, '#ffffff99')], [20.5, 26, .96]],
  tarrina: (c, d) => [[P('M8 28h48l-5 24q-1 4-5 4H18q-4 0-5-4Z', c), R(6, 21, 52, 8, 3, d)], [22, 31, .84]],
  bolsa: (c, d) => [[P('M14 10l3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3q-2 22 1 46l-4-2-3 2-3-2-3 2-4-2-4 2-3-2-3 2-3-2-4 2q3-24 1-46Z', c), L('M16 17h32M15 51h34', d, 1.400), shine], [18, 21, 1.150]],
  paquete: (c, d) => [[P('M16 14l4-7h24l4 7v44H16Z', c), P('M16 14l4-7h24l4 7Z', d), R(16, 25, 32, 24, 0, '#ffffff40')], [20.5, 26, .95]],
  caja: (c, d) => [[P('M10 16l8-6h38v40l-8 7H10Z', d), R(10, 16, 38, 41, 1, c), P('M10 16l8-6h38l-8 6Z', '#ffffff66')], [16, 24, 1.080]],
  bandeja: (c, d) => [[P('M6 20h52l-4 32q0 4-4 4H14q-4 0-4-4Z', '#e4e8ea'), R(4, 17, 56, 6, 3, '#c9d0d4'), R(12, 25, 40, 26, 4, c), R(12, 25, 40, 26, 4, '#ffffff40')], [20, 26, 1]],
  tubo: (c, d) => [[P('M17 8h30l-5 40H22Z', c), R(16, 5, 32, 5, 1, d), R(24, 48, 16, 10, 2, d)], [22, 16, .84]],
  spray: (c, d) => [[P('M24 22h16q6 5 6 13v20q0 4-4 4H22q-4 0-4-4V35q0-8 6-13Z', c), P('M22 8h20v6h-6v8h-8v-6l-6 2Z', d), L('M16 8l-5-2M16 12h-6', '#8fb7cc', 1.800)], [21.5, 32, .88]],
  bote: (c, d) => [[R(17, 20, 30, 39, 7, c), R(24, 8, 16, 13, 2, d), R(17, 29, 30, 21, 0, '#ffffff40')], [22, 29.5, .84]],
  rollo: () => [[R(12, 20, 40, 36, 6, '#fff'), E(32, 20, 20, 8, '#eef1f3'), E(32, 20, 6, 2.600, '#b99b78'), L('M13 34h38M13 45h38', '#cfd8de', 1.200), P('M44 54h8v6l-4-2-4 2Z', '#fff')], null],
  huevera: () => [[...[14, 26, 38, 50].map(x => E(x, 28, 6, 8.5, '#e3ac79')), P('M6 32h52l-4 20H10Z', '#a7b08f'), L('M20 34v16M32 34v16M44 34v16', '#8b9474', 1.600)], null],
  tableta: (c, d) => [[R(14, 6, 36, 52, 3, c), P('M14 40h36v15q0 3-3 3H17q-3 0-3-3Z', '#5d3621'), L('M26 41v17M38 41v17M14 49h36', '#865236', 1.400), L('M14 40l3-2 3 2 3-2 3 2 3-2 3 2 3-2 3 2 3-2 3 2 3-2 3 2', '#e9edf0', 2)], [20, 12, 1]],
  objeto: (c, d) => [[R(9, 22, 46, 34, 4, c), R(6, 15, 52, 10, 3, d), R(28, 15, 8, 41, 0, '#ffffff66'), L('M32 15q-12-12-12-3t12 3q12-12 12-3t-12 3', d, 3)], null],
}
/** Which pack, by the shop's own format, the name or the section. The first match wins. */
const PACKED = [
  ['(?<=, )kg$|por kg|a granel', 'suelto'], ['solar', 'bote'],
  ['papel higienic|papel de cocina|rollo', 'rollo'], ['huevos? .*(gallina|camper|suelo|talla|fresco)|^huevos|huevera', 'huevera'],
  ['juguete|juego|bazar|coche|muneca|lego|peluche', 'objeto'],
  ['aceite', 'botella'], ['vino|cava|champan|vermut|vermouth|sidra|licor|whisky|ginebra|ron\\b|vodka|brandy|sangria|espumoso|prosecco', 'vino'],
  ['conserva|en aceite|escabeche|atun claro|mejillones|berberechos|melva|caballa', 'conserva'],
  ['brik|^leche\\b|leche (entera|semi|desnat|sin|fresca|uht)|bebida de (soja|avena|almendra|arroz|coco)|bebida vegetal|caldo|gazpacho|salmorejo|zumo|nectar|nata para|tomate frito', 'brik'],
  ['garrafa|^detergente|suavizante|lejia|friegasuelos', 'garrafa'], ['spray|limpiador|quitagrasa|limpiacristales|desodorante|laca|ambientador|pistola', 'spray'],
  ['dentifric|tubo|crema de manos|pomada', 'tubo'], ['champu|gel\\b|locion|acondicionador|enjuague|lavavajillas|ketchup|mostaza|colonia|jabon|serum|botella de|bote\\b', 'bote'],
  ['bebida de cafe|cafe (latte|con leche)|yogur|natilla|flan|kefir|cuajada|arroz con leche|gelatina|mousse|postre|vaso|bifidus', 'vaso'], ['tableta|chocolate (negro|con leche|blanco|puro)|^chocolate|turron', 'tableta'], 
  ['cerveza|lata|cola\\b|refresco|tonica|energetic|energy', 'lata'], ['agua\\b|botella|isotonic|gaseosa|te frio', 'botella'],
  ['tarro|mermelada|miel\\b|aceituna|encurtido|pepinillo|crema de cacao|mayonesa|mahonesa|salsa|pesto|garbanzos? cocid|cocid[ao]s?|alubias|esparragos|cafe soluble|especia|oregano|potito|mascarilla|crema facial|contorno', 'tarro'],
  ['mantequilla|margarina|hummus|guacamole|queso (crema|untar|fresco|batido)|tarrina|helado|ensaladilla|para untar|pate', 'tarrina'],
  ['cereales|galletas|infusion|te\\b|capsula|caja|estuche|pizza|barritas|pastillas|lavadora|bombon|polvoron|panettone|tarta', 'caja'],
  ['harina|azucar|arroz|pan rallado|sal\\b|cafe|levadura|legumbre', 'paquete'],
  ['patatas fritas|snack|frutos secos|congelad|ensalada|bolsa|pasta|macarron|espagueti|lenteja|garbanzo|pienso|pan de molde|nachos|gominola|caramelo|toallita|panal|rallado|palomita|pipas|almendra|nuez|nueces|cacahuete|pistacho|anacardo', 'bolsa'],
  ['frutas?|verdura|panaderia|pan de horno|barra|baguette|a granel|pieza|^quesos?\\b', 'suelto'],
  ['carne|charcuteria|pescad|marisco|lonchas|bandeja|jamon|pollo|hamburgues|plato|embutido|gourmet', 'bandeja'],
]
const compiled = list => list.map(([words, ...rest]) => [new RegExp('(?:^|(?<=[^a-z]))(?:' + words + ')'), ...rest])
const inside = compiled(INSIDE), packed = compiled(PACKED)
const darker = c => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * .74).toString(16).padStart(2, '0')).join('')
const VINO = [[/blanco|verdejo|albarino|rueda|chardonnay|cava|sidra/, '#a9b356'], [/rosado|sangria/, '#e58a92'], [/whisky|ron\b|brandy|licor/, '#b9782f'], [/./, '#5e2433']]
const TINT = [[/desnatad/, '#e58aa8'], [/semidesnatad/, '#7cc48d'], [/sin lactosa/, '#a58cd0']]

/** Whether the words of a name say enough to draw it. */
export const known = name => inside.some(row => row[0].test(plain(name)))

/** Chooses the pieces of a drawing from the name, format and section of a product. */
export function pieces(name, detail = '', section = '') {
  const n = plain(name), about = [n, plain(detail), plain(section)]
  const first = list => { for (const t of about) for (const row of list) if (row[0].test(t)) return row }
  // In «Pollo relleno con arándanos» the chicken comes first; in «Yogur con arándanos» yoghurt says little, so the fruit wins.
  const lead = t => inside.map(row => [row, t.search(row[0])]).filter(x => x[1] >= 0).sort((a, b) => (a[0][3] ?? 0) - (b[0][3] ?? 0) || a[1] - b[1])[0]?.[0]
  const what = about.map(lead).find(Boolean), pack = first(packed)?.[1] ?? 'bolsa'
  let c = what?.[2] ?? '#a9b8c2'
  if (pack === 'vino') c = VINO.find(v => v[0].test(n))[1]
  if (/leche/.test(n) && pack === 'brik') c = (/semidesnatad/.test(n) ? TINT[1] : TINT.find(t => t[0].test(n)))?.[1] ?? c
  return { pack: pack === 'suelto' && !what ? 'bolsa' : pack, what: pack === 'vino' ? INSIDE.find(x => x[0].startsWith('uva')) : what, c }
}
/** The drawing as plain data: a list of [tag, attributes, children]. */
export function drawing(name, detail, section, brand) {
  const { pack, what, c } = pieces(name, detail, section), [shapes, at] = PACKS[pack](c, darker(c))
  const all = [...shapes, ...(at && what ? [['g', { transform: `translate(${at[0]} ${at[1]}) scale(${at[2]})` }, what[1]]] : [])]
  if (!brand) return all
  // The brand goes on a label in front, as wide as the drawing, so that it can be read in a list.
  const size = Math.min(13, 96 / brand.length)
  return [['g', { transform: 'translate(5 -2) scale(.84)' }, all], R(1, 45, 62, 18, 4, '#fff'), ['rect', { x: 1, y: 45, width: 62, height: 18, rx: 4, fill: 'none', stroke: darker(c), 'stroke-width': 1.5 }],
    ['text', { x: 32, y: 54 + size * .35, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 700, fill: darker(darker(c)), ...(brand.length > 9 ? { textLength: 57, lengthAdjust: 'spacingAndGlyphs' } : {}) }, brand]]
}
export function draw(name, detail, section, brand) {
  const make = ([tag, attributes, kids = []]) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v)
    e.append(...(typeof kids === 'string' ? [kids] : kids.map(make)))
    return e
  }
  return make(['svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' }, drawing(name, detail, section, brand)])
}
