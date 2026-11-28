export interface AirportInfo {
  iata: string;
  name: string;
  city: string;
  country: string;
  tz: string;
}

// Derived from OurAirports (Public Domain / CC0) & IANA tzdb
const RAW_AIRPORTS: Array<[string, string, string, string, string]> = [
  // Nepal
  ["KTM", "Tribhuvan International Airport", "Kathmandu", "NP", "Asia/Kathmandu"],
  ["PKR", "Pokhara International Airport", "Pokhara", "NP", "Asia/Kathmandu"],
  ["BWA", "Gautam Buddha International Airport", "Bhairahawa", "NP", "Asia/Kathmandu"],
  ["BIR", "Biratnagar Airport", "Biratnagar", "NP", "Asia/Kathmandu"],
  ["KEP", "Nepalgunj Airport", "Nepalgunj", "NP", "Asia/Kathmandu"],
  ["DHI", "Dhangadhi Airport", "Dhangadhi", "NP", "Asia/Kathmandu"],
  ["BDP", "Bhadrapur Airport", "Bhadrapur", "NP", "Asia/Kathmandu"],
  ["JKR", "Janakpur Airport", "Janakpur", "NP", "Asia/Kathmandu"],
  ["SIF", "Simara Airport", "Simara", "NP", "Asia/Kathmandu"],
  ["BHR", "Bharatpur Airport", "Bharatpur", "NP", "Asia/Kathmandu"],
  // India
  ["DEL", "Indira Gandhi International Airport", "New Delhi", "IN", "Asia/Kolkata"],
  ["BOM", "Chhatrapati Shivaji Maharaj International Airport", "Mumbai", "IN", "Asia/Kolkata"],
  ["BLR", "Kempegowda International Airport", "Bengaluru", "IN", "Asia/Kolkata"],
  ["HYD", "Rajiv Gandhi International Airport", "Hyderabad", "IN", "Asia/Kolkata"],
  ["MAA", "Chennai International Airport", "Chennai", "IN", "Asia/Kolkata"],
  ["CCU", "Netaji Subhas Chandra Bose International Airport", "Kolkata", "IN", "Asia/Kolkata"],
  ["PNQ", "Pune Airport", "Pune", "IN", "Asia/Kolkata"],
  ["AMD", "Sardar Vallabhbhai Patel International Airport", "Ahmedabad", "IN", "Asia/Kolkata"],
  ["COK", "Cochin International Airport", "Kochi", "IN", "Asia/Kolkata"],
  ["GOI", "Goa International Airport", "Goa", "IN", "Asia/Kolkata"],
  ["GOX", "Manohar International Airport", "Mopa", "IN", "Asia/Kolkata"],
  ["JAI", "Jaipur International Airport", "Jaipur", "IN", "Asia/Kolkata"],
  ["LKO", "Chaudhary Charan Singh International Airport", "Lucknow", "IN", "Asia/Kolkata"],
  ["VNS", "Lal Bahadur Shastri International Airport", "Varanasi", "IN", "Asia/Kolkata"],
  ["PAT", "Jay Prakash Narayan Airport", "Patna", "IN", "Asia/Kolkata"],
  ["IXB", "Bagdogra Airport", "Siliguri", "IN", "Asia/Kolkata"],
  ["GAU", "Lokpriya Gopinath Bordoloi International Airport", "Guwahati", "IN", "Asia/Kolkata"],
  ["BBI", "Biju Patnaik International Airport", "Bhubaneswar", "IN", "Asia/Kolkata"],
  ["IXC", "Shaheed Bhagat Singh International Airport", "Chandigarh", "IN", "Asia/Kolkata"],
  ["ATQ", "Sri Guru Ram Dass Jee International Airport", "Amritsar", "IN", "Asia/Kolkata"],
  ["SXR", "Sheikh ul-Alam International Airport", "Srinagar", "IN", "Asia/Kolkata"],
  ["TRV", "Thiruvananthapuram International Airport", "Thiruvananthapuram", "IN", "Asia/Kolkata"],
  ["CJB", "Coimbatore International Airport", "Coimbatore", "IN", "Asia/Kolkata"],
  ["IDR", "Devi Ahilyabai Holkar Airport", "Indore", "IN", "Asia/Kolkata"],
  ["NAG", "Dr. Babasaheb Ambedkar International Airport", "Nagpur", "IN", "Asia/Kolkata"],
  ["VTZ", "Visakhapatnam Airport", "Visakhapatnam", "IN", "Asia/Kolkata"],
  ["RPR", "Swami Vivekananda Airport", "Raipur", "IN", "Asia/Kolkata"],
  ["IXR", "Birsa Munda Airport", "Ranchi", "IN", "Asia/Kolkata"],
  ["DED", "Jolly Grant Airport", "Dehradun", "IN", "Asia/Kolkata"],
  ["UDR", "Maharana Pratap Airport", "Udaipur", "IN", "Asia/Kolkata"],
  ["JDH", "Jodhpur Airport", "Jodhpur", "IN", "Asia/Kolkata"],
  // South & Southeast Asia
  ["DAC", "Hazrat Shahjalal International Airport", "Dhaka", "BD", "Asia/Dhaka"],
  ["CMB", "Bandaranaike International Airport", "Colombo", "LK", "Asia/Colombo"],
  ["PBH", "Paro International Airport", "Paro", "BT", "Asia/Thimphu"],
  ["MLE", "Velana International Airport", "Male", "MV", "Indian/Maldives"],
  ["SIN", "Singapore Changi Airport", "Singapore", "SG", "Asia/Singapore"],
  ["BKK", "Suvarnabhumi Airport", "Bangkok", "TH", "Asia/Bangkok"],
  ["DMK", "Don Mueang International Airport", "Bangkok", "TH", "Asia/Bangkok"],
  ["KUL", "Kuala Lumpur International Airport", "Kuala Lumpur", "MY", "Asia/Kuala_Lumpur"],
  ["CGK", "Soekarno-Hatta International Airport", "Jakarta", "ID", "Asia/Jakarta"],
  ["DPS", "Ngurah Rai International Airport", "Denpasar", "ID", "Asia/Makassar"],
  ["HAN", "Noi Bai International Airport", "Hanoi", "VN", "Asia/Ho_Chi_Minh"],
  ["SGN", "Tan Son Nhat International Airport", "Ho Chi Minh City", "VN", "Asia/Ho_Chi_Minh"],
  ["MNL", "Ninoy Aquino International Airport", "Manila", "PH", "Asia/Manila"],
  ["HKG", "Hong Kong International Airport", "Hong Kong", "HK", "Asia/Hong_Kong"],
  ["TPE", "Taiwan Taoyuan International Airport", "Taipei", "TW", "Asia/Taipei"],
  ["ICN", "Incheon International Airport", "Seoul", "KR", "Asia/Seoul"],
  ["NRT", "Narita International Airport", "Tokyo", "JP", "Asia/Tokyo"],
  ["HND", "Haneda Airport", "Tokyo", "JP", "Asia/Tokyo"],
  ["KIX", "Kansai International Airport", "Osaka", "JP", "Asia/Tokyo"],
  ["PEK", "Beijing Capital International Airport", "Beijing", "CN", "Asia/Shanghai"],
  ["PVG", "Shanghai Pudong International Airport", "Shanghai", "CN", "Asia/Shanghai"],
  ["CAN", "Guangzhou Baiyun International Airport", "Guangzhou", "CN", "Asia/Shanghai"],
  // Middle East
  ["DXB", "Dubai International Airport", "Dubai", "AE", "Asia/Dubai"],
  ["AUH", "Zayed International Airport", "Abu Dhabi", "AE", "Asia/Dubai"],
  ["SHJ", "Sharjah International Airport", "Sharjah", "AE", "Asia/Dubai"],
  ["DOH", "Hamad International Airport", "Doha", "QA", "Asia/Qatar"],
  ["BAH", "Bahrain International Airport", "Manama", "BH", "Asia/Bahrain"],
  ["KWI", "Kuwait International Airport", "Kuwait City", "KW", "Asia/Kuwait"],
  ["MCT", "Muscat International Airport", "Muscat", "OM", "Asia/Muscat"],
  ["RUH", "King Khalid International Airport", "Riyadh", "SA", "Asia/Riyadh"],
  ["JED", "King Abdulaziz International Airport", "Jeddah", "SA", "Asia/Riyadh"],
  ["IST", "Istanbul Airport", "Istanbul", "TR", "Europe/Istanbul"],
  ["SAW", "Sabiha Gokcen International Airport", "Istanbul", "TR", "Europe/Istanbul"],
  // Europe
  ["LHR", "London Heathrow Airport", "London", "GB", "Europe/London"],
  ["LGW", "London Gatwick Airport", "London", "GB", "Europe/London"],
  ["MAN", "Manchester Airport", "Manchester", "GB", "Europe/London"],
  ["CDG", "Charles de Gaulle Airport", "Paris", "FR", "Europe/Paris"],
  ["FRA", "Frankfurt Airport", "Frankfurt", "DE", "Europe/Berlin"],
  ["MUC", "Munich Airport", "Munich", "DE", "Europe/Berlin"],
  ["AMS", "Amsterdam Airport Schiphol", "Amsterdam", "NL", "Europe/Amsterdam"],
  ["ZRH", "Zurich Airport", "Zurich", "CH", "Europe/Zurich"],
  ["FCO", "Leonardo da Vinci International Airport", "Rome", "IT", "Europe/Rome"],
  ["MAD", "Adolfo Suarez Madrid-Barajas Airport", "Madrid", "ES", "Europe/Madrid"],
  ["BCN", "Josep Tarradellas Barcelona-El Prat Airport", "Barcelona", "ES", "Europe/Madrid"],
  ["VIE", "Vienna International Airport", "Vienna", "AT", "Europe/Vienna"],
  ["DUB", "Dublin Airport", "Dublin", "IE", "Europe/Dublin"],
  // North America
  ["JFK", "John F. Kennedy International Airport", "New York", "US", "America/New_York"],
  ["EWR", "Newark Liberty International Airport", "Newark", "US", "America/New_York"],
  ["BOS", "Logan International Airport", "Boston", "US", "America/New_York"],
  ["IAD", "Washington Dulles International Airport", "Washington", "US", "America/New_York"],
  ["ATL", "Hartsfield-Jackson Atlanta International Airport", "Atlanta", "US", "America/New_York"],
  ["MIA", "Miami International Airport", "Miami", "US", "America/New_York"],
  ["ORD", "O'Hare International Airport", "Chicago", "US", "America/Chicago"],
  ["DFW", "Dallas/Fort Worth International Airport", "Dallas", "US", "America/Chicago"],
  ["DEN", "Denver International Airport", "Denver", "US", "America/Denver"],
  ["SFO", "San Francisco International Airport", "San Francisco", "US", "America/Los_Angeles"],
  ["LAX", "Los Angeles International Airport", "Los Angeles", "US", "America/Los_Angeles"],
  ["SEA", "Seattle-Tacoma International Airport", "Seattle", "US", "America/Los_Angeles"],
  ["YYZ", "Toronto Pearson International Airport", "Toronto", "CA", "America/Toronto"],
  ["YVR", "Vancouver International Airport", "Vancouver", "CA", "America/Vancouver"],
  // Oceania
  ["SYD", "Sydney Kingsford Smith Airport", "Sydney", "AU", "Australia/Sydney"],
  ["MEL", "Melbourne Airport", "Melbourne", "AU", "Australia/Melbourne"],
  ["BNE", "Brisbane Airport", "Brisbane", "AU", "Australia/Brisbane"],
  ["AKL", "Auckland Airport", "Auckland", "NZ", "Pacific/Auckland"],
];

const AIRPORT_MAP = new Map<string, AirportInfo>(
  RAW_AIRPORTS.map(([iata, name, city, country, tz]) => [
    iata,
    { iata, name, city, country, tz },
  ])
);

export function lookupAirport(code: string | null | undefined): AirportInfo | null {
  if (!code) return null;
  return AIRPORT_MAP.get(code.trim().toUpperCase()) ?? null;
}

export function isKnownAirportCode(code: string | null | undefined): boolean {
  return lookupAirport(code) !== null;
}

export function countryDefaultTimezone(country: string): string | null {
  const c = country.trim().toUpperCase();
  const map: Record<string, string> = {
    IN: "Asia/Kolkata",
    INDIA: "Asia/Kolkata",
    NP: "Asia/Kathmandu",
    NEPAL: "Asia/Kathmandu",
    SG: "Asia/Singapore",
    AE: "Asia/Dubai",
    QA: "Asia/Qatar",
    GB: "Europe/London",
    UK: "Europe/London",
    US: "America/New_York",
  };
  return map[c] ?? null;
}
