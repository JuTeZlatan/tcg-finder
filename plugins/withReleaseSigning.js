// Signature de la version du Play Store (configuration native par config plugin, android/ n'est jamais modifié à la main).
// La clé et ses mots de passe restent hors du projet : scripts/build-apk.ps1 -Store les transmet à Gradle le temps de la
// compilation (propriétés TCGF_STORE_FILE, TCGF_STORE_PASSWORD, TCGF_KEY_ALIAS, TCGF_KEY_PASSWORD). Sans -Store, l'APK
// d'essai garde la signature de test : il s'installe par-dessus les précédents.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = 'TCGF_STORE_FILE';
const SIGNING = `
        release {
            if (project.hasProperty('${MARK}')) {
                storeFile file(project.property('${MARK}'))
                storePassword project.property('TCGF_STORE_PASSWORD')
                keyAlias project.property('TCGF_KEY_ALIAS')
                keyPassword project.property('TCGF_KEY_PASSWORD')
            }
        }`;

module.exports = (config) => withAppBuildGradle(config, (c) => {
  let gradle = c.modResults.contents;
  if (gradle.includes(MARK)) return c; // déjà fait (prebuild sans --clean)
  const replaceOnce = (find, by) => {
    const next = gradle.replace(find, by);
    if (next === gradle) throw new Error('withReleaseSigning : build.gradle a changé de forme, plugin à adapter');
    gradle = next;
  };
  replaceOnce(/signingConfigs\s*\{/, (m) => m + SIGNING);
  replaceOnce(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/, `$1signingConfig project.hasProperty('${MARK}') ? signingConfigs.release : signingConfigs.debug`);
  c.modResults.contents = gradle;
  return c;
});
