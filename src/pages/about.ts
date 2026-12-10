import { h } from '../ui/dom';
import { page } from '../ui/shell';

/** The team, in the order of the credits. */
const TEAM: { role: string; icon: string; names: string[] }[] = [
  { role: 'Proje Yöneticisi', icon: '🧭', names: ['Ali Kılıçlıoğlu'] },
  { role: 'Sanat Yönetmeni', icon: '🎨', names: ['Ekrem Acar'] },
  { role: 'Grafik Tasarım', icon: '🖌️', names: ['Ceyhun Doğan', 'Emre Bişgen', 'Celal Karasakal', 'Hüseyin Konukseven'] },
  { role: 'Editör', icon: '📖', names: ['Savaş Kürşat Yirmibeş', 'Nihat Ballı'] },
  { role: 'Web Tasarımı', icon: '💻', names: ['Zeynep Kılıçlıoğlu'] },
];

/** "Hakkımızda": what the project is, who made it and for whom, and the team. */
export function renderAbout(app: HTMLElement) {
  document.title = 'Hakkımızda | Hikâyelerle Kültürüm';
  const p = (...parts: (string | Node)[]) => h('p', null, ...parts);
  app.replaceChildren(
    ...page(
      'about',
      h(
        'article',
        { class: 'about' },
        h('h1', null, 'Hakkımızda'),
        h(
          'div',
          { class: 'about-text' },
          p(
            'Bir bayram sabahının heyecanı, mahalle fırınından gelen ekmek kokusu, dedenin anlattığı bir hikâye… Kültürümüz, çocukların tanıdığı ve zamanla kendi hayatlarına kattığı böyle küçük anlarda yaşar. ',
            h('strong', null, 'Hikâyelerle Kültürüm'),
            ', bu anları Türkçeyle buluşturmak için doğdu.',
          ),
          p(
            h('strong', null, 'T.C. Houston Eğitim Ataşeliği tarafından hayata geçirilen'),
            ' projemiz, özellikle Amerika Birleşik Devletleri’nde yaşayan 4–11 yaş arası Türk ve çift dilli çocukların Türkçeyle bağlarını güçlendirmeyi amaçlıyor. Çocukların iki dil ve iki kültür arasında büyüyen dünyalarına, merakla açabilecekleri bir hikâye kapısı sunuyoruz.',
          ),
          p(
            'Hikâyelerimizde çocuklar Elif ve Can’la birlikte Türkiye’nin sokaklarını, sofralarını, sanatlarını ve geleneklerini keşfediyor. Nasreddin Hoca’yla düşünüyor, ebrunun renklerine şaşırıyor, mangala oynuyor; kimi zaman Kapadokya’da bir taya yardım ediyor, kimi zaman bir vapur yolculuğunda denizi korumanın önemini fark ediyor. Okuma, dinleme ve etkileşimli keşiflerle Türkçeyi anlamlı bir bağlam içinde deneyimliyorlar.',
          ),
          p(
            'İçeriklerimizi hazırlarken Türkiye Yüzyılı Maarif Modeli’nin değerler yaklaşımını gözetiyoruz. Sevgi, saygı, dürüstlük, sorumluluk ve yardımseverlik gibi değerleri, karakterlerin günlük yaşamda yaptığı seçimler ve kurduğu ilişkiler aracılığıyla işliyoruz. Çocukların soru sormalarına, farklı duyguları anlamalarına ve kendi düşüncelerini ifade etmelerine alan açıyoruz.',
          ),
          p(
            'Hikâyelerle Kültürüm, aileleri de bu keşfin bir parçası olmaya davet ediyor. Birlikte okunan bir sayfanın, “Bizim ailemizde bu nasıl yapılır?” sorusuna; o sorunun da kuşaklar arasında paylaşılan bir anıya dönüşmesini istiyoruz.',
          ),
          p(
            'Dileğimiz, çocukların Türkçeyi kullanırken kendilerini rahat hissetmeleri, kültürel miraslarını tanımaktan mutluluk duymaları ve kendi hikâyelerini anlatacak cesareti bulmaları.',
          ),
        ),
        h('h2', null, 'Proje ekibimiz'),
        h(
          'ul',
          { class: 'team' },
          ...TEAM.map((t) =>
            h(
              'li',
              { class: 'team-card' },
              h('span', { class: 'team-ico', 'aria-hidden': 'true' }, t.icon),
              h('h3', null, t.role),
              h('ul', null, ...t.names.map((n) => h('li', null, n))),
            ),
          ),
        ),
        h('p', { class: 'about-back' }, h('a', { class: 'btn', href: '#/' }, 'Kitaplara dön')),
      ),
    ),
  );
  return () => {};
}
