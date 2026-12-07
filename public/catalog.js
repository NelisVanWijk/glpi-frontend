// Explicit GLPI v2 resource allowlist, shared by server and interface.
export const assets = {
 Computer:'Computers', Monitor:'Monitoren', NetworkEquipment:'Netwerkapparatuur', Peripheral:'Randapparatuur', Phone:'Telefoons', Printer:'Printers', Software:'Software', SoftwareLicense:'Softwarelicenties', Certificate:'Certificaten', Appliance:'Applicaties', Unmanaged:'Onbeheerde apparaten', Rack:'Racks', Enclosure:'Behuizingen', PDU:'PDU’s', PassiveDCEquipment:'Passieve DC-apparatuur', Cable:'Kabels', Socket:'Aansluitingen', Cartridge:'Cartridges', Consumable:'Verbruiksartikelen'
};
export const modules = {
 problems:['Problemen','/Assistance/Problem','assistance',true], changes:['Wijzigingen','/Assistance/Change','assistance',true],
 recurring:['Terugkerende tickets','/Assistance/RecurringTicket','assistance',false],
 projects:['Projecten','/Project','projects',true], projecttasks:['Projecttaken','/Project/Task','projects',false],
 contracts:['Contracten','/Management/Contract','management',true], suppliers:['Leveranciers','/Management/Supplier','management',true],
 contacts:['Contactpersonen','/Management/Contact','management',false], licenses:['Licenties','/Management/License','management',true],
 budgets:['Budgetten','/Management/Budget','management',true], documents:['Documenten','/Management/Document','management',false],
 domains:['Domeinen','/Management/Domain','management',true], databases:['Databases','/Management/Database','management',true],
 databaseinstances:['Database-instanties','/Management/DatabaseInstance','management',true], datacenters:['Datacenters','/Management/DataCenter','management',true], clusters:['Clusters','/Management/Cluster','management',true], lines:['Lijnen','/Management/Line','management',true],
 users:['Gebruikers','/Administration/User','administration',false], groups:['Groepen','/Administration/Group','administration',false], entities:['Entiteiten','/Administration/Entity','administration',false], profiles:['Profielen','/Administration/Profile','administration',false], events:['Gebeurtenissenlog','/Administration/EventLog','administration',false],
 reminders:['Herinneringen','/Tools/Reminder','tools',false], feeds:['RSS-feeds','/Tools/RSSFeed','tools',false],
};
export const groups = {assistance:'Servicedesk',projects:'Projectmanagement',management:'Bedrijfsbeheer',administration:'Administratie',tools:'Hulpmiddelen'};
export const assetGroups = { 'Werkplekken':['Computer','Monitor','Peripheral','Phone','Printer'], 'Infrastructuur':['NetworkEquipment','Appliance','Unmanaged','Rack','Enclosure','PDU','PassiveDCEquipment','Cable','Socket'], 'Software & voorraad':['Software','SoftwareLicense','Certificate','Cartridge','Consumable'] };
