import { useEffect, useState } from 'react';
import { countriesAdmin } from '@/lib/adminData';
import { mergeCountries } from '@/data/countries';

/** Built-in + admin-managed countries (name + flag), A-Z. Starts with just the
 * built-in ones and fills in the Firestore ones when they arrive. */
export default function useCountries() {
  const [countries, setCountries] = useState(() => mergeCountries());
  useEffect(() => {
    countriesAdmin
      .list()
      .then((list) => setCountries(mergeCountries(list)))
      .catch(() => {
        // Rules not published yet / offline: the built-in countries still work.
      });
  }, []);
  return countries;
}
