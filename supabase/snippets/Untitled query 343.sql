CREATE POLICY "Allow all on titsmart-images"
ON storage.objects FOR ALL
TO public
USING (bucket_id = 'titsmart-images')
WITH CHECK (bucket_id = 'titsmart-images');