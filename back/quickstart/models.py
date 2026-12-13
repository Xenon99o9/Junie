from django.db import models
from django.contrib.auth.models import User
# Create your models here.

class Project(models.Model):

    owner = models.ForeignKey(
        User, 
        on_delete=models.CASCADE, 
        related_name='projects',
        null=True 
    )

    title = models.TextField()
    description = models.TextField(null=True, blank=True)
    public = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.title

class Card(models.Model):
    class CardType(models.TextChoices):
        TEXT = 'text', 'Text'
        IMAGE = 'image', 'Image'
        IMAGE_TEXT = 'image_text', 'Image + Text'

    project = models.ForeignKey(
        Project,
        on_delete=models.CASCADE,
        related_name='cards',
    )

    card_type = models.CharField(
        max_length=20,
        choices=CardType.choices,
        default=CardType.TEXT,
    )
    text = models.TextField(null=True, blank=True)
    image = models.ImageField(upload_to='cards/', null=True, blank=True)
    image_url = models.URLField(max_length=1000, null=True, blank=True)
    x = models.FloatField()
    y = models.FloatField()
    width = models.FloatField()
    height = models.FloatField()
    index = models.IntegerField()

    def __str__(self):
        return self.text or f"Card #{self.pk} ({self.card_type})"
    
class Wire(models.Model):
    
    class Side(models.TextChoices):
        NORTH = 'n', 'North'
        SOUTH = 's', 'South'
        EAST = 'e', 'East'
        WEST = 'w', 'West'
    
    project = models.ForeignKey(
        Project, 
        on_delete=models.CASCADE, 
        related_name='wires'
    )
    
    fromId = models.IntegerField(null=True)
    toId = models.IntegerField(null=True)
    
    fromSide = models.CharField(max_length=1, choices=Side.choices, default=Side.NORTH)
    toSide = models.CharField(max_length=1, choices=Side.choices, default=Side.NORTH)